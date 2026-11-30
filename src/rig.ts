import { sample, toJsonSchema, validate, SchemaError, type Schema } from "./schema.ts";
import type { Engine } from "./engines/types.ts";

export type RunAgentOptions<T> = {
  name: string;
  instructions: string;
  input: unknown;
  schema: Schema;
  engine: Engine;
  maxTurns?: number;
  timeoutMs?: number;
};

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new SchemaError("response is not JSON", "");
  }
}

/** Invoke engine, validate against schema, repair on failure. */
export async function runAgent<T>(opts: RunAgentOptions<T>): Promise<T> {
  const maxTurns = opts.maxTurns ?? 3;
  const timeoutMs = opts.timeoutMs ?? Number(process.env["SDLC_TIMEOUT_MS"] ?? 300_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("timeout", "AbortError")), timeoutMs);
  timer.unref();

  const jsonSchema = toJsonSchema(opts.schema);
  const schemaJson = JSON.stringify(jsonSchema, null, 2);
  const exampleJson = JSON.stringify(sample(opts.schema, "example"), null, 2);
  const inputJson = JSON.stringify(opts.input, null, 2);
  let lastError = "";

  try {
    for (let turn = 1; turn <= maxTurns; turn++) {
      const steering =
        turn === maxTurns
          ? `\n\nLAST TURN: return ONLY valid JSON. Every required key must be present. No markdown fences.`
          : "";
      const repair = lastError
        ? `\n\nPrevious output failed validation: ${lastError}
Return a full corrected JSON object. Required keys cannot be omitted.
Shape example (replace with real content):\n${exampleJson}`
        : "";
      // Cursor CLI ignores outputSchema; put the contract in the prompt.
      const prompt = `${opts.instructions}

Return ONLY one JSON object (no markdown fences) that validates against this JSON Schema.
Every key listed in "required" must be present (use "" or [] if empty; use null only where the schema allows null).

JSON Schema:
${schemaJson}

Input:
${inputJson}${repair}${steering}`;

      const raw = await opts.engine.ask(prompt, {
        signal: controller.signal,
        outputSchema: jsonSchema,
      });
      try {
        const value = extractJson(raw);
        validate(opts.schema, value);
        return value as T;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (turn === maxTurns) throw new Error(`${opts.name}: invalid output after ${maxTurns} turns: ${lastError}`);
      }
    }
    throw new Error(`${opts.name}: unreachable`);
  } finally {
    clearTimeout(timer);
    await opts.engine.close().catch(() => {});
  }
}
