import { parseArgs } from "node:util";
import { loadConfig } from "./config.ts";
import { collectContext, resolveSource, type SourceKind } from "./pipeline.ts";
import { runOrchestrator, runReviewOnly, runSecurityOnly } from "./orchestrator.ts";
import {
  emitReport,
  FAIL_THRESHOLD,
  maxLevel,
  renderReview,
  renderRun,
  renderSecurity,
} from "./report.ts";

const HELP = `sdlc — local SDLC assistant (v1: review + security + orchestrator)

Usage: sdlc <command> [options]

Commands
  init        Copy sdlc.config.json + prompts/ into this project
  run         Orchestrator: optional think, then review ∥ security
  review      Code review only
  security    Security review only

Options
  --source <unstaged|staged|branch|files|raw>   default: config pipeline.defaultSource
  --base <branch>       for --source branch (default main)
  --file <path>         repeatable; for --source files
  --raw <text>          for --source raw (or pass trailing args as text)
  --engine <name>       override engine for all roles (mock|cursor|anthropic|…)
  --config <path>       default sdlc.config.json
  --out <dir>           report directory
  --fail-on <none|critical|high|medium>
  --think / --no-think  override orchestrator.useThink (run only)
  --force               overwrite files on init
  --json                print JSON
  -h, --help

Install the CLI once (no sudo):
  cd ~/Projects/sdlc && ./scripts/install.sh
`;

const log = (msg: string) => process.stderr.write(`\x1b[2m[sdlc]\x1b[0m ${msg}\n`);

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      source: { type: "string" },
      base: { type: "string" },
      file: { type: "string", multiple: true },
      raw: { type: "string" },
      engine: { type: "string" },
      config: { type: "string", default: "sdlc.config.json" },
      out: { type: "string" },
      "fail-on": { type: "string" },
      think: { type: "boolean" },
      "no-think": { type: "boolean" },
      force: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  const [command, ...rest] = positionals;
  if (!command || values.help || command === "help") {
    process.stdout.write(HELP);
    return;
  }

  if (command === "init") {
    const { initProject } = await import("./init.ts");
    await initProject(process.cwd(), values.force);
    return;
  }

  const config = loadConfig(values.config);
  const outDir = values.out ?? config.outDir;
  const failOn = values["fail-on"] ?? config.failOn;
  if (!(failOn in FAIL_THRESHOLD)) throw new Error(`Invalid --fail-on ${failOn}`);

  const source = resolveSource(values.source, config.pipeline.defaultSource);
  const rawText = values.raw ?? (source === "raw" ? rest.join(" ") : undefined);
  if (source === "raw" && !rawText?.trim()) throw new Error('source=raw needs --raw or trailing text');
  if (source === "files" && !(values.file?.length)) throw new Error("source=files needs --file");

  const ctx = await collectContext({
    source: source as SourceKind,
    base: values.base,
    files: values.file,
    raw: rawText,
    maxDiffChars: config.pipeline.maxDiffChars,
  });
  log(`${ctx.meta} files=${ctx.changedFiles.length} secrets=${ctx.secretHits.length}`);

  let exitCode = 0;
  const print = (data: unknown, md: string) => {
    process.stdout.write(values.json ? JSON.stringify(data, null, 2) + "\n" : md);
  };

  switch (command) {
    case "review": {
      const result = await runReviewOnly(config, ctx, values.engine);
      const md = renderReview(result);
      await emitReport(outDir, "review", result, md);
      print(result, md);
      log(`saved ${outDir}/review.md`);
      exitCode = maxLevel({ review: result }) >= FAIL_THRESHOLD[failOn]! ? 1 : 0;
      break;
    }
    case "security": {
      const result = await runSecurityOnly(config, ctx, values.engine);
      const md = renderSecurity(result);
      await emitReport(outDir, "security", result, md);
      print(result, md);
      log(`saved ${outDir}/security.md`);
      exitCode = maxLevel({ security: result }) >= FAIL_THRESHOLD[failOn]! ? 1 : 0;
      break;
    }
    case "run": {
      const useThink = values.think ? true : values["no-think"] ? false : undefined;
      const report = await runOrchestrator({
        config,
        ctx,
        engineOverride: values.engine,
        useThink,
      });
      const md = renderRun(report);
      await emitReport(outDir, "run", report, md);
      print(report, md);
      log(`saved ${outDir}/run.md`);
      exitCode = maxLevel(report) >= FAIL_THRESHOLD[failOn]! ? 1 : 0;
      break;
    }
    default:
      throw new Error(`Unknown command "${command}". Run sdlc --help.`);
  }

  if (exitCode) log(`failing: findings reached --fail-on ${failOn}`);
  process.exitCode = exitCode;
}

main().catch((err) => {
  log(`error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 2;
});
