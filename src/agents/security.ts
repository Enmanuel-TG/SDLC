import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { s, type Schema } from "../schema.ts";
import { runAgent } from "../rig.ts";
import type { Engine } from "../engines/types.ts";
import type { ContextPackage } from "../pipeline.ts";

export const securitySchema: Schema = s.object({
  riskLevel: s.enum("critical", "high", "medium", "low", "none"),
  summary: s.string,
  findings: s.array(
    s.object({
      severity: s.enum("critical", "high", "medium", "low", "info"),
      title: s.string,
      cwe: s.nullable(s.string),
      file: s.string,
      line: s.nullable(s.int),
      detail: s.string,
      remediation: s.string,
    }),
  ),
  checklist: s.array(s.string),
});

export type SecurityResult = {
  riskLevel: "critical" | "high" | "medium" | "low" | "none";
  summary: string;
  findings: Array<{
    severity: "critical" | "high" | "medium" | "low" | "info";
    title: string;
    cwe: string | null;
    file: string;
    line: number | null;
    detail: string;
    remediation: string;
  }>;
  checklist: string[];
};

export async function runSecurity(
  ctx: ContextPackage,
  engine: Engine,
  promptPath = "prompts/security.md",
): Promise<SecurityResult> {
  const instructions = await readFile(resolve(process.cwd(), promptPath), "utf8");
  return runAgent<SecurityResult>({
    name: "security",
    instructions,
    schema: securitySchema,
    engine,
    input: {
      diff: ctx.text,
      changedFiles: ctx.changedFiles,
      secretHits: ctx.secretHits,
      meta: ctx.meta,
    },
  });
}
