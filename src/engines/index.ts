import type { EngineConfig, RoleName, SdlcConfig } from "../config.ts";
import type { Engine } from "./types.ts";
import { mockEngine } from "./mock.ts";
import { cursorEngine } from "./cursor.ts";
import { anthropicEngine } from "./anthropic.ts";
import type { Schema } from "../schema.ts";
import { reviewSchema } from "../agents/review.ts";
import { securitySchema } from "../agents/security.ts";
import { thinkSchema } from "../agents/think.ts";

const ROLE_SCHEMA: Record<RoleName, Schema> = {
  think: thinkSchema,
  review: reviewSchema,
  security: securitySchema,
};

export function createEngineForRole(config: SdlcConfig, role: RoleName, engineOverride?: string): Engine {
  const roleCfg = config.roles[role];
  const engineName = engineOverride ?? roleCfg.engine;
  const engineCfg: EngineConfig | undefined = config.engines[engineName];
  if (!engineCfg) throw new Error(`Unknown engine "${engineName}" for role ${role}`);
  const model = roleCfg.model;

  switch (engineCfg.type) {
    case "mock":
      return mockEngine(ROLE_SCHEMA[role])({ model });
    case "cursor-cli":
      return cursorEngine({ command: engineCfg.command })({ model });
    case "anthropic":
      return anthropicEngine({ apiKeyEnv: engineCfg.apiKeyEnv })({ model });
    default:
      throw new Error(`Unsupported engine type`);
  }
}
