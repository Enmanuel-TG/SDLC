import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export type RoleName = "think" | "review" | "security";

export type EngineConfig =
  | { type: "mock" }
  | { type: "cursor-cli"; command?: string }
  | { type: "anthropic"; apiKeyEnv?: string };

export type SdlcConfig = {
  engines: Record<string, EngineConfig>;
  roles: Record<RoleName, { engine: string; model: string }>;
  orchestrator: { useThink: boolean; parallel: Array<"review" | "security"> };
  pipeline: { defaultSource: string; maxDiffChars: number };
  failOn: "none" | "critical" | "high" | "medium";
  outDir: string;
  prompts?: Partial<Record<RoleName | "orchestrator", string>>;
};

const DEFAULTS: SdlcConfig = {
  engines: {
    mock: { type: "mock" },
    cursor: { type: "cursor-cli" },
    anthropic: { type: "anthropic", apiKeyEnv: "ANTHROPIC_API_KEY" },
  },
  roles: {
    think: { engine: "mock", model: "default" },
    review: { engine: "mock", model: "default" },
    security: { engine: "mock", model: "default" },
  },
  orchestrator: { useThink: false, parallel: ["review", "security"] },
  pipeline: { defaultSource: "unstaged", maxDiffChars: 120_000 },
  failOn: "none",
  outDir: ".sdlc/reports",
};

export function loadConfig(path = "sdlc.config.json"): SdlcConfig {
  const file = resolve(process.cwd(), path);
  if (!existsSync(file)) return structuredClone(DEFAULTS);
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<SdlcConfig>;
  return {
    ...DEFAULTS,
    ...raw,
    engines: { ...DEFAULTS.engines, ...raw.engines },
    roles: { ...DEFAULTS.roles, ...raw.roles },
    orchestrator: { ...DEFAULTS.orchestrator, ...raw.orchestrator },
    pipeline: { ...DEFAULTS.pipeline, ...raw.pipeline },
  };
}
