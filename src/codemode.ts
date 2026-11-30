/**
 * Code Mode: the model writes a function, the host runs it against the diff.
 * ponytail: node:vm is not the Workers isolate. It has no process, require, or fetch.
 * Upgrade path: Cloudflare DynamicWorkerExecutor when this CLI runs inside a Worker.
 */
import vm from "node:vm";
import type { SdlcConfig } from "./config.ts";
import { createEngineForRole } from "./engines/index.ts";
import {
  packChosen,
  splitPieces,
  type ContextPackage,
  type DiffPiece,
} from "./pipeline.ts";

type CodeApi = {
  files: () => { path: string; bytes: number }[];
  entry: () => { path: string; text: string } | null;
  hunk: (path: string) => string | null;
};

const HUNK_CAP = 8_000;

function apiFor(pieces: DiffPiece[]): CodeApi {
  const byFile = new Map(pieces.map((piece) => [piece.file, piece.body]));
  const entry = pieces.find((piece) => /(?:^|\/)(?:index|main)\.[a-z0-9]+$/i.test(piece.file));
  return {
    files: () => pieces.map((piece) => ({ path: piece.file, bytes: piece.body.length })),
    entry: () => (entry ? { path: entry.file, text: entry.body.slice(0, HUNK_CAP) } : null),
    hunk: (path: string) => {
      const body = byFile.get(path);
      if (body == null) return null;
      return body.length > HUNK_CAP ? body.slice(0, HUNK_CAP) : body;
    },
  };
}

function asPaths(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (value && typeof value === "object" && "files" in value) return asPaths(value.files);
  return [];
}

function unwrap(raw: string): string {
  const fenced = raw.trim().match(/```(?:javascript|js|json)?\s*([\s\S]*?)```/);
  return (fenced?.[1] ?? raw).trim().replace(/^export\s+default\s+/, "");
}

/** Run model-written code. Returns only paths that exist in the diff. */
export function selectPaths(raw: string, pieces: DiffPiece[]): string[] {
  const known = new Set(pieces.map((piece) => piece.file));
  const keep = (paths: string[]) => paths.filter((path) => known.has(path));
  const body = unwrap(raw);
  if (body.startsWith("{") || body.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(body);
      const paths = keep(asPaths(parsed));
      if (paths.length) return paths;
    } catch {
      /* not JSON; try it as code */
    }
  }
  const context = vm.createContext(apiFor(pieces));
  const script = new vm.Script(`"use strict";\n(${body})()`, { filename: "codemode.js" });
  const value: unknown = script.runInContext(context, { timeout: 1000 });
  return keep(asPaths(value));
}

function promptFor(pieces: DiffPiece[]): string {
  const preview = pieces
    .slice(0, 40)
    .map((piece) => `- ${piece.file} (${piece.body.length})`)
    .join("\n");
  return `Select files for review. Return ONLY a JavaScript function expression, no markdown.
Globals, all sync:
- files(): { path: string, bytes: number }[]
- entry(): { path: string, text: string } | null
- hunk(path: string): string | null
The function returns a string array of paths. Include entry() when it is not null.
Do not return file contents. ${pieces.length} files.
${preview}${pieces.length > 40 ? "\n…" : ""}`;
}

function release(ctx: ContextPackage): ContextPackage {
  const { held: _held, ...rest } = ctx;
  return rest;
}

/** When the diff does not fit, ask for code and keep only the paths it returns. Mock keeps the deterministic cut. */
export async function fitWithCodeMode(
  ctx: ContextPackage,
  opts: { config: SdlcConfig; engineOverride?: string; maxDiffChars: number },
): Promise<ContextPackage> {
  if (ctx.scale === "ok" || !ctx.held) return release(ctx);
  const pieces = splitPieces(ctx.held);
  const engineName = opts.engineOverride ?? opts.config.roles.review.engine;
  const engineCfg = opts.config.engines[engineName];
  if (!engineCfg || engineCfg.type === "mock" || !pieces.length) return release(ctx);

  const engine = createEngineForRole(opts.config, "review", opts.engineOverride);
  let wanted: string[] = [];
  let mode = "fallback";
  try {
    const raw = await engine.ask(promptFor(pieces));
    wanted = selectPaths(raw, pieces);
    mode = "sandbox";
  } catch {
    wanted = [];
  } finally {
    await engine.close().catch(() => {});
  }

  const packed = packChosen(pieces, wanted, opts.maxDiffChars);
  return {
    ...release(ctx),
    text: packed.text,
    omittedFiles: packed.omittedFiles,
    meta: `${ctx.meta} codemode=${mode}`,
  };
}
