/**
 * Anthropic Messages API via fetch (no SDK).
 * Auth: ANTHROPIC_API_KEY (or apiKeyEnv from config).
 */
import type { EngineFactory } from "./types.ts";

const DEFAULT_MODEL = "claude-sonnet-4-20250514";

export function anthropicEngine(options: { apiKeyEnv?: string; maxTokens?: number } = {}): EngineFactory {
  const keyEnv = options.apiKeyEnv ?? "ANTHROPIC_API_KEY";
  const maxTokens = options.maxTokens ?? 16_000;

  return (agentOptions) => {
    const apiKey = process.env[keyEnv];
    if (!apiKey) throw new Error(`Missing API key: set ${keyEnv}`);
    const model = agentOptions.model && agentOptions.model !== "default" ? agentOptions.model : DEFAULT_MODEL;
    const messages: Array<{ role: "user" | "assistant"; content: string }> = [];

    return {
      async ask(prompt, askOptions = {}) {
        messages.push({ role: "user", content: prompt });
        const body: Record<string, unknown> = {
          model,
          max_tokens: maxTokens,
          messages,
        };
        if (askOptions.outputSchema) {
          body.output_config = {
            format: { type: "json_schema", schema: askOptions.outputSchema },
          };
        }
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify(body),
          signal: askOptions.signal,
        });
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Anthropic ${res.status}: ${text.slice(0, 400)}`);
        }
        const data = (await res.json()) as {
          content?: Array<{ type: string; text?: string }>;
        };
        const text = data.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n") ?? "";
        messages.push({ role: "assistant", content: text });
        return text;
      },
      async close() {},
    };
  };
}
