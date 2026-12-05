import type { ToolName } from "@lupus/protocol";

export interface AgentModelConfig {
  provider: "openai" | "anthropic" | "google" | "deepseek" | "openrouter";
  modelId: string;
  temperature?: number;
}

export const SUPPORTED_TOOLS: readonly ToolName[] = [
  "wolf_chat",
  "wolf_kill",
  "seer_check",
  "witch_act",
  "hunter_shoot",
  "day_speak",
  "cast_vote",
  "last_words",
] as const;
