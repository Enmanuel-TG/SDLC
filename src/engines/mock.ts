import { sample, type Schema } from "../schema.ts";
import type { EngineFactory } from "./types.ts";

/** Offline engine: returns a schema-valid placeholder. */
export function mockEngine(schema: Schema): EngineFactory {
  return () => ({
    async ask(_prompt, options = {}) {
      // Prefer validating against our Schema via sample(); outputSchema is ignored for shape.
      void options;
      return JSON.stringify(sample(schema, "result"));
    },
    async close() {},
  });
}
