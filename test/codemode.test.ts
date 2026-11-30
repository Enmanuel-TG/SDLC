import { test } from "node:test";
import assert from "node:assert/strict";
import { selectPaths } from "../src/codemode.ts";
import { packChosen, type DiffPiece } from "../src/pipeline.ts";

const pieces: DiffPiece[] = [
  { file: "sub/leaf.ts", body: "diff --git a/sub/leaf.ts b/sub/leaf.ts\n+leaf\n" },
  { file: "index.ts", body: "diff --git a/index.ts b/index.ts\n+entry\n" },
];

test("sandbox code returns known paths and cannot see process", () => {
  assert.deepEqual(
    selectPaths("() => files().map((file) => file.path)", pieces),
    ["sub/leaf.ts", "index.ts"],
  );
  assert.throws(() => selectPaths("() => process.pid", pieces));
});

test("a function that returns the entry file keeps it and drops the rest when the budget is tight", () => {
  const packed = packChosen(pieces, ["index.ts"], pieces[1]!.body.length);
  assert.match(packed.text, /index\.ts/);
  assert.doesNotMatch(packed.text, /leaf/);
  assert.deepEqual(packed.omittedFiles, ["sub/leaf.ts"]);
});
