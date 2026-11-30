import { test } from "node:test";
import assert from "node:assert/strict";
import { s, sample, validate, SchemaError } from "../src/schema.ts";

test("sample + validate round-trip for nested object", () => {
  const schema = s.object({
    verdict: s.enum("approve", "comment"),
    n: s.int,
    items: s.array(s.string),
    line: s.nullable(s.int),
  });
  const value = sample(schema, "root");
  validate(schema, value);
  assert.equal((value as { verdict: string }).verdict, "approve");
});

test("validate rejects wrong types", () => {
  assert.throws(() => validate(s.int, "x"), SchemaError);
});
