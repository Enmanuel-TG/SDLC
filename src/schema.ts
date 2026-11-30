/**
 * Tiny JSON-shape schema + validate + sample (for mock). No Zod.
 * ponytail: enough for our agents; upgrade to Zod if schemas get huge.
 */

export type Schema =
  | { kind: "string" }
  | { kind: "int" }
  | { kind: "boolean" }
  | { kind: "null" }
  | { kind: "enum"; values: readonly string[] }
  | { kind: "array"; items: Schema }
  | { kind: "object"; props: Record<string, Schema>; required?: readonly string[] }
  | { kind: "nullable"; of: Schema };

export const s = {
  string: { kind: "string" } as Schema,
  int: { kind: "int" } as Schema,
  boolean: { kind: "boolean" } as Schema,
  null: { kind: "null" } as Schema,
  enum: (...values: string[]): Schema => ({ kind: "enum", values }),
  array: (items: Schema): Schema => ({ kind: "array", items }),
  object: (props: Record<string, Schema>, required?: string[]): Schema => ({
    kind: "object",
    props,
    required: required ?? Object.keys(props),
  }),
  nullable: (of: Schema): Schema => ({ kind: "nullable", of }),
};

export class SchemaError extends Error {
  path: string;
  constructor(message: string, path: string) {
    super(path ? `${path}: ${message}` : message);
    this.name = "SchemaError";
    this.path = path;
  }
}

export function validate(schema: Schema, value: unknown, path = ""): void {
  switch (schema.kind) {
    case "string":
      if (typeof value !== "string") throw new SchemaError("expected string", path);
      return;
    case "int":
      if (typeof value !== "number" || !Number.isInteger(value)) throw new SchemaError("expected int", path);
      return;
    case "boolean":
      if (typeof value !== "boolean") throw new SchemaError("expected boolean", path);
      return;
    case "null":
      if (value !== null) throw new SchemaError("expected null", path);
      return;
    case "enum":
      if (typeof value !== "string" || !schema.values.includes(value)) {
        throw new SchemaError(`expected one of ${schema.values.join("|")}`, path);
      }
      return;
    case "nullable":
      if (value === null) return;
      validate(schema.of, value, path);
      return;
    case "array":
      if (!Array.isArray(value)) throw new SchemaError("expected array", path);
      value.forEach((item, i) => validate(schema.items, item, `${path}[${i}]`));
      return;
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new SchemaError("expected object", path);
      }
      const obj = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (!(key in obj)) throw new SchemaError("missing required key", path ? `${path}.${key}` : key);
      }
      for (const [key, child] of Object.entries(schema.props)) {
        if (key in obj) validate(child, obj[key], path ? `${path}.${key}` : key);
      }
      return;
    }
  }
}

/** Placeholder value that satisfies the schema (mock engine). */
export function sample(schema: Schema, name = "value"): unknown {
  switch (schema.kind) {
    case "string":
      return `(mock ${name})`;
    case "int":
      return 1;
    case "boolean":
      return false;
    case "null":
      return null;
    case "enum":
      return schema.values[0];
    case "nullable":
      return sample(schema.of, name);
    case "array":
      return [sample(schema.items, name)];
    case "object": {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(schema.props)) out[key] = sample(child, key);
      return out;
    }
  }
}

/** JSON Schema-ish object for engines that accept outputSchema (best-effort). */
export function toJsonSchema(schema: Schema): Record<string, unknown> {
  switch (schema.kind) {
    case "string":
      return { type: "string" };
    case "int":
      return { type: "integer" };
    case "boolean":
      return { type: "boolean" };
    case "null":
      return { type: "null" };
    case "enum":
      return { type: "string", enum: [...schema.values] };
    case "nullable":
      return { anyOf: [toJsonSchema(schema.of), { type: "null" }] };
    case "array":
      return { type: "array", items: toJsonSchema(schema.items) };
    case "object":
      return {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(schema.props).map(([k, v]) => [k, toJsonSchema(v)]),
        ),
        required: [...(schema.required ?? Object.keys(schema.props))],
        additionalProperties: false,
      };
  }
}
