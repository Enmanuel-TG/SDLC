import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReviewResult } from "./agents/review.ts";
import type { SecurityResult } from "./agents/security.ts";

const ICON: Record<string, string> = {
  blocker: "🛑",
  critical: "🛑",
  major: "🟠",
  high: "🟠",
  minor: "🟡",
  medium: "🟡",
  nit: "⚪",
  low: "⚪",
  info: "🔵",
};

export function renderReview(r: ReviewResult): string {
  const verdict = { approve: "✅ Approve", comment: "💬 Comment", request_changes: "❌ Request changes" }[
    r.verdict
  ];
  const findings = r.findings
    .map(
      (f) =>
        `#### ${ICON[f.severity] ?? ""} [${f.severity}] ${f.title} — \`${f.file}${f.line != null ? `:${f.line}` : ""}\`
_${f.category}_ · ${f.detail}

**Suggestion:** ${f.suggestion}`,
    )
    .join("\n\n");
  return `# Code review

**Verdict:** ${verdict}

${r.summary}

## Findings
${findings || "_None._"}

## Strengths
${r.strengths.map((x) => `- ${x}`).join("\n") || "_None._"}
`;
}

export function renderSecurity(r: SecurityResult): string {
  const findings = r.findings
    .map(
      (f) =>
        `#### ${ICON[f.severity] ?? ""} [${f.severity}] ${f.title}${f.cwe ? ` (${f.cwe})` : ""} — \`${f.file}${f.line != null ? `:${f.line}` : ""}\`
${f.detail}

**Remediation:** ${f.remediation}`,
    )
    .join("\n\n");
  return `# Security review

**Risk:** ${r.riskLevel}

${r.summary}

## Findings
${findings || "_None._"}

## Checklist
${r.checklist.map((x) => `- ${x}`).join("\n") || "_None._"}
`;
}

export type RunReport = {
  review?: ReviewResult;
  security?: SecurityResult;
};

export function renderRun(r: RunReport): string {
  const parts = [`# SDLC run\n`];
  if (r.review) parts.push(renderReview(r.review), "\n---\n");
  if (r.security) parts.push(renderSecurity(r.security));
  return parts.join("\n");
}

export async function emitReport(outDir: string, name: string, data: unknown, markdown: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, `${name}.json`), JSON.stringify(data, null, 2));
  await writeFile(join(outDir, `${name}.md`), markdown);
}

/** A later small run must not leave the previous handoff in place. */
export async function clearResume(outDir: string): Promise<void> {
  await rm(join(outDir, "resume.md"), { force: true });
  await rm(join(outDir, "resume.json"), { force: true });
}

/** Unified severity rank for --fail-on (maps both scales). */
export const RANK: Record<string, number> = {
  blocker: 4,
  critical: 4,
  major: 3,
  high: 3,
  minor: 2,
  medium: 2,
  nit: 1,
  low: 1,
  info: 0,
  none: 0,
};

export const FAIL_THRESHOLD: Record<string, number> = {
  none: Infinity,
  critical: 4,
  high: 3,
  medium: 2,
};

export function maxLevel(report: RunReport): number {
  let max = 0;
  for (const f of report.review?.findings ?? []) max = Math.max(max, RANK[f.severity] ?? 0);
  for (const f of report.security?.findings ?? []) max = Math.max(max, RANK[f.severity] ?? 0);
  if (report.security) max = Math.max(max, RANK[report.security.riskLevel] ?? 0);
  return max;
}
