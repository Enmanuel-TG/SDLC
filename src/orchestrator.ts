import type { SdlcConfig } from "./config.ts";
import { createEngineForRole } from "./engines/index.ts";
import { runReview, type ReviewResult } from "./agents/review.ts";
import { runSecurity, type SecurityResult } from "./agents/security.ts";
import { runThink } from "./agents/think.ts";
import type { ContextPackage } from "./pipeline.ts";
import type { RunReport } from "./report.ts";

function focusContext(ctx: ContextPackage, focusFiles: string[]): ContextPackage {
  if (!focusFiles.length) return ctx;
  const set = new Set(focusFiles);
  const known = ctx.changedFiles.filter((f) => set.has(f));
  // Keep full text if we cannot slice a diff cheaply; workers still see file list narrowed.
  // ponytail: full diff filter by file hunks can come later if diffs get huge.
  return { ...ctx, changedFiles: known.length ? known : ctx.changedFiles };
}

export type OrchestratorOptions = {
  config: SdlcConfig;
  ctx: ContextPackage;
  engineOverride?: string;
  useThink?: boolean;
};

export async function runOrchestrator(opts: OrchestratorOptions): Promise<RunReport> {
  const { config, engineOverride } = opts;
  const useThink = opts.useThink ?? config.orchestrator.useThink;
  let ctx = opts.ctx;
  const report: RunReport = {};

  if (useThink) {
    const thinkEngine = createEngineForRole(config, "think", engineOverride);
    report.think = await runThink(ctx, thinkEngine, config.prompts?.orchestrator ?? "prompts/orchestrator.md");
    ctx = focusContext(ctx, report.think.focusFiles);
  }

  const parallel = config.orchestrator.parallel;
  const tasks: Array<Promise<void>> = [];

  if (parallel.includes("review")) {
    tasks.push(
      (async () => {
        const engine = createEngineForRole(config, "review", engineOverride);
        report.review = await runReview(ctx, engine, config.prompts?.review ?? "prompts/review.md");
      })(),
    );
  }
  if (parallel.includes("security")) {
    tasks.push(
      (async () => {
        const engine = createEngineForRole(config, "security", engineOverride);
        report.security = await runSecurity(ctx, engine, config.prompts?.security ?? "prompts/security.md");
      })(),
    );
  }

  await Promise.all(tasks);
  return report;
}

export async function runReviewOnly(
  config: SdlcConfig,
  ctx: ContextPackage,
  engineOverride?: string,
): Promise<ReviewResult> {
  return runReview(
    ctx,
    createEngineForRole(config, "review", engineOverride),
    config.prompts?.review ?? "prompts/review.md",
  );
}

export async function runSecurityOnly(
  config: SdlcConfig,
  ctx: ContextPackage,
  engineOverride?: string,
): Promise<SecurityResult> {
  return runSecurity(
    ctx,
    createEngineForRole(config, "security", engineOverride),
    config.prompts?.security ?? "prompts/security.md",
  );
}
