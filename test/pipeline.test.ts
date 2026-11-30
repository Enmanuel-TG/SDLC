import { test } from "node:test";
import assert from "node:assert/strict";
import { collectContext, redactSecrets, scanForSecrets } from "../src/pipeline.ts";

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
});
