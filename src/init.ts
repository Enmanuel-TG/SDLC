/**
 * Copy config + prompts into the current project so `sdlc` just works from cwd.
 */
import { cp, mkdir, readFile, writeFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const log = (msg: string) => process.stderr.write(`\x1b[2m[sdlc]\x1b[0m ${msg}\n`);

async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function packageRoot(): string {
  // src/init.ts → repo root
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

async function ensureGitignore(cwd: string): Promise<void> {
  const gi = join(cwd, ".gitignore");
  const line = ".sdlc/";
  if (await exists(gi)) {
    const text = await readFile(gi, "utf8");
    if (text.split("\n").some((l) => l.trim() === line || l.trim() === ".sdlc")) {
      log("gitignore already ignores .sdlc/");
      return;
    }
    await writeFile(gi, text.endsWith("\n") ? `${text}${line}\n` : `${text}\n${line}\n`);
    log("updated .gitignore (.sdlc/)");
    return;
  }
  await writeFile(gi, `${line}\n`);
  log("added .gitignore (.sdlc/)");
}

export async function initProject(cwd = process.cwd(), force = false): Promise<void> {
  const root = packageRoot();
  const destConfig = join(cwd, "sdlc.config.json");
  const destPrompts = join(cwd, "prompts");

  if ((await exists(destConfig)) && !force) {
    log("skip sdlc.config.json (exists; use --force)");
  } else {
    const had = await exists(destConfig);
    await cp(join(root, "sdlc.config.json"), destConfig);
    log(`${had ? "replaced" : "added"} sdlc.config.json`);
  }

  if ((await exists(destPrompts)) && !force) {
    log("skip prompts/ (exists; use --force)");
  } else {
    const had = await exists(destPrompts);
    await mkdir(dirname(destPrompts), { recursive: true });
    await cp(join(root, "prompts"), destPrompts, { recursive: true });
    log(`${had ? "replaced" : "added"} prompts/`);
  }

  await ensureGitignore(cwd);
  log("done. Try: sdlc run --engine mock --source unstaged");
}
