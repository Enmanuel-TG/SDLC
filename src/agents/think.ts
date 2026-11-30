import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { s, type Schema } from "../schema.ts";
import { runAgent } from "../rig.ts";
import type { Engine } from "../engines/types.ts";
import type { ContextPackage } from "../pipeline.ts";

export const thinkSchema: Schema = s.object({
  focusFiles: s.array(s.string),
  notes: s.string,
});

export type ThinkResult = { focusFiles: string[]; notes: string };

export async function runThink(
  ctx: ContextPackage,
  engine: Engine,
  promptPath = "prompts/orchestrator.md",
): Promise<ThinkResult> {
  const instructions = await readFile(resolve(process.cwd(), promptPath), "utf8");
  return runAgent<ThinkResult>({
    name: "think",
    instructions,
    schema: thinkSchema,
    engine,
    input: {
      changedFiles: ctx.changedFiles,
      meta: ctx.meta,
      diffHead: ctx.text.slice(0, 4000),
    },
  });
}
