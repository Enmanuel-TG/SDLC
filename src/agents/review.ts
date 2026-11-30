import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { s, type Schema } from "../schema.ts";
import { runAgent } from "../rig.ts";
import type { Engine } from "../engines/types.ts";
import type { ContextPackage } from "../pipeline.ts";

export const reviewSchema: Schema = s.object({
  verdict: s.enum("approve", "comment", "request_changes"),
  summary: s.string,
  findings: s.array(
    s.object({
      severity: s.enum("blocker", "major", "minor", "nit"),
      category: s.enum(
        "correctness",
        "security",
        "performance",
        "reliability",
        "maintainability",
        "testing",
        "style",
        "scope",
      ),
      file: s.string,
      line: s.nullable(s.int),
      title: s.string,
      detail: s.string,
      suggestion: s.string,
    }),
  ),
  strengths: s.array(s.string),
});

export type ReviewResult = {
  verdict: "approve" | "comment" | "request_changes";
  summary: string;
  findings: Array<{
    severity: "blocker" | "major" | "minor" | "nit";
    category: string;
    file: string;
    line: number | null;
    title: string;
    detail: string;
    suggestion: string;
  }>;
  strengths: string[];
};

export async function runReview(
  ctx: ContextPackage,
  engine: Engine,
  promptPath = "prompts/review.md",
): Promise<ReviewResult> {
  const instructions = await readFile(resolve(process.cwd(), promptPath), "utf8");
  return runAgent<ReviewResult>({
    name: "review",
    instructions,
    schema: reviewSchema,
    engine,
    input: {
      diff: ctx.text,
      changedFiles: ctx.changedFiles,
      meta: ctx.meta,
    },
  });
}
