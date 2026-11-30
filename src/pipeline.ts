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

/** ok: cabe. moderate: se pasa un poco, se revisa. split: se puede, pero dividirlo sale caro. huge: no se lee ni se guarda. */
export type DiffScale = "ok" | "moderate" | "split" | "huge";

export type ContextPackage = {
  source: SourceKind;
  text: string;
  changedFiles: string[];
  omittedFiles: string[];
  secretHits: string[];
  meta: string;
  scale: DiffScale;
  totalChars: number;
  /** Full redacted diff, only while Code Mode selects a slice. Never sent to a model. */
  held?: string;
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

/** Por encima de esto el diff no se manda ni se escribe. ponytail: tope fijo; el presupuesto cómodo sigue siendo maxDiffChars. */
export const SPLIT_CEILING = 1_000_000;

const ENTRY_FILE = /(?:^|\/)(?:index|main)\.[a-z0-9]+$/i;

export function classifyScale(total: number, max: number): DiffScale {
  if (total <= max) return "ok";
  if (total <= max * 2) return "moderate";
  if (total <= SPLIT_CEILING) return "split";
  return "huge";
}

export type DiffPiece = { file: string; body: string };

function fileFromGit(body: string): string {
  const named = body.match(/^diff --git a\/(.+?) b\//);
  return named?.[1] ?? "(diff)";
}

export function splitPieces(text: string): DiffPiece[] {
  if (!text.trim()) return [];
  if (text.includes("diff --git ")) {
    return text
      .split(/(?=^diff --git )/m)
      .filter((part) => part.trim())
      .map((body) => ({ file: fileFromGit(body), body }));
  }
  if (text.startsWith("### ") || text.includes("\n### ")) {
    return text
      .split(/(?=^### )/m)
      .filter((part) => part.trim())
      .map((body) => ({ file: body.match(/^### (.+)/)?.[1] ?? "(file)", body }));
  }
  return [{ file: "(input)", body: text }];
}

/** El index/main más cercano a la raíz va primero: una pasada posterior no lo puede perder. */
function pinEntry(pieces: DiffPiece[]): DiffPiece[] {
  let best = -1;
  let bestRank = Infinity;
  pieces.forEach((piece, index) => {
    if (!ENTRY_FILE.test(piece.file)) return;
    const rank = piece.file.split("/").length;
    if (rank < bestRank) {
      bestRank = rank;
      best = index;
    }
  });
  if (best <= 0) return pieces;
  const next = pieces.slice();
  const [hit] = next.splice(best, 1);
  next.unshift(hit!);
  return next;
}

export function packPieces(pieces: DiffPiece[], max: number): { text: string; omittedFiles: string[] } {
  const included: string[] = [];
  const omittedFiles: string[] = [];
  let used = 0;
  for (const piece of pinEntry(pieces)) {
    const body = piece.body.endsWith("\n") ? piece.body : `${piece.body}\n`;
    if (used + body.length <= max) {
      included.push(body);
      used += body.length;
      continue;
    }
    if (!included.length) {
      included.push(truncate(body, max, piece.file));
      used = max;
      continue;
    }
    omittedFiles.push(piece.file);
  }
  return { text: included.join(""), omittedFiles };
}

/** Entry file first, then the paths the sandbox returned. Unknown names are ignored. */
export function choosePieces(pieces: DiffPiece[], wanted: string[]): DiffPiece[] {
  const byFile = new Map(pieces.map((piece) => [piece.file, piece]));
  const chosen: DiffPiece[] = [];
  const seen = new Set<string>();
  const add = (piece?: DiffPiece) => {
    if (!piece || seen.has(piece.file)) return;
    seen.add(piece.file);
    chosen.push(piece);
  };
  const ordered = pinEntry(pieces);
  if (ordered[0] && ENTRY_FILE.test(ordered[0].file)) add(ordered[0]);
  for (const name of wanted) add(byFile.get(name));
  return chosen.length ? chosen : ordered;
}

export function packChosen(
  pieces: DiffPiece[],
  wanted: string[],
  max: number,
): { text: string; omittedFiles: string[] } {
  const chosen = choosePieces(pieces, wanted);
  const packed = packPieces(chosen, max);
  const skipped = new Set(packed.omittedFiles);
  const included = new Set(chosen.filter((piece) => !skipped.has(piece.file)).map((piece) => piece.file));
  return {
    text: packed.text,
    omittedFiles: pieces.map((piece) => piece.file).filter((file) => !included.has(file)),
  };
}

export function applyBudget(
  text: string,
  files: string[],
  max: number,
): { text: string; omittedFiles: string[]; scale: DiffScale; totalChars: number } {
  const totalChars = text.length;
  const scale = classifyScale(totalChars, max);
  if (scale === "huge") return { text: "", omittedFiles: files, scale, totalChars };
  if (scale === "ok") return { text, omittedFiles: [], scale, totalChars };
  const packed = packPieces(splitPieces(text), max);
  return { text: packed.text, omittedFiles: packed.omittedFiles, scale, totalChars };
}

export function scaleNote(ctx: ContextPackage): string {
  if (ctx.scale === "ok" || (ctx.scale === "huge" && !ctx.text)) return "";
  const lines = [
    ctx.scale === "huge"
      ? "> El diff es enorme. Esta pasada solo cubre un recorte elegido por código. El resto no se guardó."
      : "> El proceso terminó. Este diff se pasa del tamaño cómodo: busca la manera de que los pull requests sean más fáciles de leer.",
  ];
  if (ctx.omittedFiles.length) lines.push(`> En esta pasada no entraron: ${ctx.omittedFiles.join(", ")}.`);
  if (ctx.scale === "split" || ctx.scale === "huge") {
    lines.push("> Para seguir, lee `resume.md` en esta misma carpeta. Ahí quedó en qué archivos se detuvo.");
  }
  return `${lines.join("\n")}\n\n`;
}

function quoteFile(file: string): string {
  return /^[A-Za-z0-9._@/+:-]+$/.test(file) ? `--file ${file}` : `--file '${file.replaceAll("'", `'\\''`)}'`;
}

/** Instrucciones cortas para el agente. Nunca incluye el diff. */
export function resumeInstructions(ctx: ContextPackage): string {
  if (ctx.scale === "huge" && !ctx.text) {
    const files = ctx.changedFiles.length ? ctx.changedFiles.map((file) => `- ${file}`).join("\n") : "- (sin nombres)";
    return `# sdlc se detuvo

El diff tiene ${ctx.totalChars} caracteres. No puedo leer ni guardar tanto contexto.

## Archivos
${files}

Parte el cambio en pull requests más chicos y vuelve a correr sdlc.
`;
  }

  const reviewed = ctx.changedFiles.filter((file) => !ctx.omittedFiles.includes(file));
  const pending = ctx.omittedFiles;
  const next = pending.length
    ? `Sigue solo con los pendientes. No vuelvas a leer los revisados.\n\n\`\`\`bash\nsdlc run --source files ${pending.map(quoteFile).join(" ")}\n\`\`\``
    : `Se revisó el inicio de un solo bloque (${ctx.text.length} caracteres de ${ctx.totalChars}). El resto no se guardó. Parte ese bloque por archivos y vuelve a correr sdlc.`;

  return `# sdlc resume

El diff tiene ${ctx.totalChars} caracteres. Se puede ejecutar, pero dividirlo en una sola lectura sale caro. Esta pasada cubrió lo que cabe.

## Revisado
${reviewed.length ? reviewed.map((file) => `- ${file}`).join("\n") : "- (inicio del bloque)"}

## Pendiente
${pending.length ? pending.map((file) => `- ${file}`).join("\n") : "- (sin archivos nombrados)"}

## Siguiente
${next}
`;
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
        chunks.push(`### ${f}\n${body}`);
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
  const redacted = redactSecrets(text);
  const budget = applyBudget(redacted, changedFiles, max);

  return {
    source: opts.source,
    text: budget.text,
    changedFiles,
    omittedFiles: budget.omittedFiles,
    secretHits,
    meta: `${meta} scale=${budget.scale} chars=${budget.totalChars}`,
    scale: budget.scale,
    totalChars: budget.totalChars,
    held: budget.scale === "ok" ? undefined : redacted,
  };
}

export function resolveSource(value: string | undefined, fallback: string): SourceKind {
  const v = (value ?? fallback) as SourceKind;
  if (!["unstaged", "staged", "branch", "files", "raw"].includes(v)) {
    throw new Error(`Invalid --source ${value}. Use unstaged|staged|branch|files|raw`);
  }
  return v;
}
