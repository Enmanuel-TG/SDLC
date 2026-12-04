import type { SdlcConfig } from "./config.ts";
import { createEngineForRole } from "./engines/index.ts";
import { runReview, type ReviewResult } from "./agents/review.ts";
import { runSecurity, type SecurityResult } from "./agents/security.ts";
import type { ContextPackage } from "./pipeline.ts";
import type { RunReport } from "./report.ts";

export type OrchestratorOptions = {
  config: SdlcConfig;
  ctx: ContextPackage;
  engineOverride?: string;
};

export async function runOrchestrator(opts: OrchestratorOptions): Promise<RunReport> {
  const { config, ctx, engineOverride } = opts;
  const report: RunReport = {};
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
