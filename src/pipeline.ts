/**
 * Deterministic context gathering. Models never shell out for evidence.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type SourceKind = "unstaged" | "staged" | "branch" | "files" | "raw";

export type ContextPackage = {
  source: SourceKind;
  text: string;
  changedFiles: string[];
  secretHits: string[];
  meta: string;
};

export type PipelineOptions = {
  source: SourceKind;
  cwd?: string;
  base?: string;
  files?: string[];
  raw?: string;
  maxDiffChars?: number;
};

const SENSITIVE_PATH = /(^|\/)(\.env(\.[^/]+)?|[^/]+\.(pem|key|p12|pfx)|id_rsa|id_ed25519|credentials\.json)$/i;

export const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ["AWS access key", /AKIA[0-9A-Z]{16}/],
  ["GitHub token", /gh[pousr]_[A-Za-z0-9]{36,}/],
  ["Slack token", /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ["Private key", /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ["Google API key", /AIza[0-9A-Za-z_-]{35}/],
  ["Stripe key", /sk_live_[0-9a-zA-Z]{24,}/],
  ["Generic secret assignment", /(api[_-]?key|secret|passw(or)?d|token)\s*[:=]\s*['"][^'"\s]{12,}['"]/i],
];

export function truncate(text: string, max: number, label = "content"): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n\n[... ${label} truncated: ${text.length - max} more characters ...]`;
}

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce(
    (t, [, re]) => t.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), (m) => `${m.slice(0, 4)}…[REDACTED]`),
    text,
  );
}

export function scanForSecrets(text: string, fileHint = "(input)"): string[] {
  const hits: string[] = [];
  for (const line of text.split("\n")) {
    for (const [name, re] of SECRET_PATTERNS) {
      const m = line.match(re);
      if (m) hits.push(`${name} in ${fileHint}: ${m[0].slice(0, 4)}…[redacted]`);
    }
  }
  return hits;
}

async function git(args: string[], cwd: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 });
    return stdout.trimEnd();
  } catch {
    return "";
  }
}

function filterSensitiveFiles(files: string[]): string[] {
  return files.filter((f) => !SENSITIVE_PATH.test(f));
}

/** Untracked: include full file as a synthetic "added" diff. Skip sensitive paths. */
async function untrackedAsDiff(cwd: string): Promise<{ diff: string; files: string[] }> {
  const names = (await git(["ls-files", "--others", "--exclude-standard"], cwd)).split("\n").filter(Boolean);
  const safe = filterSensitiveFiles(names);
  const parts: string[] = [];
  for (const file of safe.slice(0, 50)) {
    try {
      const body = await readFile(join(cwd, file), "utf8");
      if (body.includes("\u0000") || body.length > 200_000) continue;
      const lines = body.split("\n");
      parts.push(`diff --git a/${file} b/${file}\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join("\n")}`);
    } catch {
      /* skip unreadable */
    }
  }
  return { diff: parts.join("\n"), files: safe };
}

export async function collectContext(opts: PipelineOptions): Promise<ContextPackage> {
  const cwd = opts.cwd ?? process.cwd();
  const max = opts.maxDiffChars ?? 120_000;
  let text = "";
  let changedFiles: string[] = [];
  let meta = "";

  switch (opts.source) {
    case "raw": {
      text = opts.raw ?? "";
      meta = "source=raw";
      break;
    }
    case "files": {
      const files = filterSensitiveFiles(opts.files ?? []);
      const chunks: string[] = [];
      for (const f of files) {
        const abs = join(cwd, f);
        if (!existsSync(abs)) continue;
        const body = await readFile(abs, "utf8");
        chunks.push(`### ${f}\n${truncate(body, 20_000, f)}`);
      }
      text = chunks.join("\n\n");
      changedFiles = files;
      meta = `source=files count=${files.length}`;
      break;
    }
    case "staged": {
      text = await git(["diff", "--cached", "--no-color", "-U3"], cwd);
      changedFiles = (await git(["diff", "--cached", "--name-only"], cwd)).split("\n").filter(Boolean);
      meta = "source=staged";
      break;
    }
    case "branch": {
      const base = opts.base ?? "main";
      text = await git(["diff", "--no-color", "-U3", `${base}...HEAD`], cwd);
      changedFiles = (await git(["diff", "--name-only", `${base}...HEAD`], cwd)).split("\n").filter(Boolean);
      meta = `source=branch base=${base}`;
      break;
    }
    case "unstaged": {
      const tracked = await git(["diff", "--no-color", "-U3", "HEAD"], cwd);
      const trackedFiles = (await git(["diff", "--name-only", "HEAD"], cwd)).split("\n").filter(Boolean);
      const extra = await untrackedAsDiff(cwd);
      text = [tracked, extra.diff].filter(Boolean).join("\n");
      changedFiles = [...new Set([...trackedFiles, ...extra.files])];
      meta = `source=unstaged untracked=${extra.files.length}`;
      break;
    }
    default:
      throw new Error(`Unknown source: ${opts.source}`);
  }

  changedFiles = filterSensitiveFiles(changedFiles);
  const secretHits = scanForSecrets(text);
  text = truncate(redactSecrets(text), max, "diff");

  return { source: opts.source, text, changedFiles, secretHits, meta };
}

export function resolveSource(value: string | undefined, fallback: string): SourceKind {
  const v = (value ?? fallback) as SourceKind;
  if (!["unstaged", "staged", "branch", "files", "raw"].includes(v)) {
    throw new Error(`Invalid --source ${value}. Use unstaged|staged|branch|files|raw`);
  }
  return v;
}
