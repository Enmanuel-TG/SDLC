import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { collectContext } from "../src/pipeline.ts";
import { runOrchestrator } from "../src/orchestrator.ts";
import { emitReport, renderRun } from "../src/report.ts";

test("orchestrator runs review∥security on mock end-to-end", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sdlc-"));
  const prev = process.cwd();
  process.chdir(join(import.meta.dirname, ".."));
  try {
    const config = loadConfig("sdlc.config.json");
    config.roles.review.engine = "mock";
    config.roles.security.engine = "mock";
    config.orchestrator.useThink = false;
    const ctx = await collectContext({
      source: "raw",
      raw: "diff --git a/x.ts b/x.ts\n+const x = 1;\n",
    });
    const report = await runOrchestrator({ config, ctx, engineOverride: "mock" });
    assert.ok(report.review);
    assert.ok(report.security);
    assert.ok(report.review.verdict);
    assert.ok(report.security.riskLevel);
    await emitReport(dir, "run", report, renderRun(report));
    const md = await readFile(join(dir, "run.md"), "utf8");
    assert.match(md, /Code review/);
    assert.match(md, /Security review/);
  } finally {
    process.chdir(prev);
  }
});

test("think path returns focusFiles with mock", async () => {
  const prev = process.cwd();
  process.chdir(join(import.meta.dirname, ".."));
  try {
    const config = loadConfig("sdlc.config.json");
    config.roles.think.engine = "mock";
    config.roles.review.engine = "mock";
    config.roles.security.engine = "mock";
    config.orchestrator.useThink = true;
    const ctx = await collectContext({
      source: "raw",
      raw: "+secret",
    });
    ctx.changedFiles = ["a.ts", "b.ts"];
    const report = await runOrchestrator({ config, ctx, useThink: true, engineOverride: "mock" });
    assert.ok(report.think);
    assert.ok(Array.isArray(report.think.focusFiles));
  } finally {
    process.chdir(prev);
  }
});
