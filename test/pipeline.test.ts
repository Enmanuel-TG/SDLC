import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyBudget,
  collectContext,
  redactSecrets,
  resumeInstructions,
  scaleNote,
  scanForSecrets,
} from "../src/pipeline.ts";

test("redactSecrets masks github tokens", () => {
  const raw = "token=ghp_abcdefghijklmnopqrstuvwxyz0123456789";
  const out = redactSecrets(raw);
  assert.match(out, /REDACTED/);
  assert.equal(scanForSecrets(raw).length, 1);
});

test("raw source collects text", async () => {
  const ctx = await collectContext({ source: "raw", raw: "hello diff", maxDiffChars: 1000 });
  assert.equal(ctx.text, "hello diff");
  assert.equal(ctx.source, "raw");
  assert.equal(ctx.scale, "ok");
  assert.equal(scaleNote(ctx), "");
});

function hunk(file: string, lines: number): string {
  return `diff --git a/${file} b/${file}\n${"+x\n".repeat(lines)}`;
}

test("a little over keeps the entry file and names what was left out", () => {
  const entry = hunk("index.ts", 4);
  const leaf = hunk("sub/leaf.ts", 1);
  const max = entry.length;
  assert.ok(leaf.length + entry.length > max && leaf.length + entry.length <= max * 2);
  const budget = applyBudget(leaf + entry, ["sub/leaf.ts", "index.ts"], max);
  assert.equal(budget.scale, "moderate");
  assert.match(budget.text, /b\/index\.ts/);
  assert.doesNotMatch(budget.text, /sub\/leaf\.ts/);
  assert.deepEqual(budget.omittedFiles, ["sub/leaf.ts"]);
});

test("huge diff is dropped instead of stored", () => {
  const budget = applyBudget("x".repeat(1_000_001), ["a.ts"], 1000);
  assert.equal(budget.scale, "huge");
  assert.equal(budget.text, "");
  assert.equal(budget.totalChars, 1_000_001);
  const note = resumeInstructions({
    source: "raw",
    text: budget.text,
    changedFiles: ["a.ts"],
    omittedFiles: budget.omittedFiles,
    secretHits: [],
    meta: "",
    scale: budget.scale,
    totalChars: budget.totalChars,
  });
  assert.match(note, /No puedo leer ni guardar tanto contexto/);
  assert.doesNotMatch(note, /x{20}/);
});

test("costly split saves a resume the agent can continue from", () => {
  const entry = hunk("index.ts", 2);
  const leaf = hunk("sub/leaf.ts", 30);
  const budget = applyBudget(leaf + entry, ["sub/leaf.ts", "index.ts"], entry.length);
  assert.equal(budget.scale, "split");
  const ctx = {
    source: "branch" as const,
    text: budget.text,
    changedFiles: ["sub/leaf.ts", "index.ts"],
    omittedFiles: budget.omittedFiles,
    secretHits: [],
    meta: "",
    scale: budget.scale,
    totalChars: budget.totalChars,
  };
  assert.match(scaleNote(ctx), /pull requests sean más fáciles de leer/);
  assert.match(scaleNote(ctx), /resume\.md/);
  const resume = resumeInstructions(ctx);
  assert.match(resume, /index\.ts/);
  assert.match(resume, /sub\/leaf\.ts/);
  assert.match(resume, /sdlc run --source files --file sub\/leaf\.ts/);
  assert.doesNotMatch(resume, /\+x/);
});
