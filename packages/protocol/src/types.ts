import { z } from "zod";

export const SeatIdSchema = z.number().int().positive();
export type SeatId = z.infer<typeof SeatIdSchema>;

export const RoleSchema = z.enum([
  "werewolf",
  "villager",
  "seer",
  "witch",
  "hunter",
]);
export type Role = z.infer<typeof RoleSchema>;

export const CampSchema = z.enum(["werewolves", "villagers"]);
export type Camp = z.infer<typeof CampSchema>;

export const PlayerKindSchema = z.enum(["ai", "human"]);
export type PlayerKind = z.infer<typeof PlayerKindSchema>;

export const PresetIdSchema = z.enum(["6p-standard", "9p-standard"]);
export type PresetId = z.infer<typeof PresetIdSchema>;

export const PhaseSchema = z.enum([
  "Setup",
  "Night_WolfChat",
  "Night_WolfKill",
  "Night_Seer",
  "Night_Witch",
  "Dawn_Hunter",
  "Dawn_LastWords",
  "Day_Discuss",
  "Day_Vote",
  "Day_PK_Discuss",
  "Day_PK_Vote",
  "Day_LastWords",
  "Day_Hunter",
  "GameOver",
]);
export type Phase = z.infer<typeof PhaseSchema>;

export const PublicPhaseSchema = z.enum([
  "Setup",
  "Night",
  "Dawn_Hunter",
  "Dawn_LastWords",
  "Day_Discuss",
  "Day_Vote",
  "Day_PK_Discuss",
  "Day_PK_Vote",
  "Day_LastWords",
  "Day_Hunter",
  "GameOver",
]);
export type PublicPhase = z.infer<typeof PublicPhaseSchema>;

export const DeathCauseSchema = z.enum([
  "wolf_kill",
  "witch_poison",
  "day_exile",
  "hunter_shoot",
]);
export type DeathCause = z.infer<typeof DeathCauseSchema>;

export const VisibilitySchema = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("public") }),
  z.object({ scope: z.literal("wolves") }),
  z.object({ scope: z.literal("player"), seat: SeatIdSchema }),
  z.object({ scope: z.literal("god") }),
]);
export type Visibility = z.infer<typeof VisibilitySchema>;

/**
 * Canonical lowercase snake_case tool / action names used by both the core FSM
 * and LLM function-calling adapters.
 */
export const ToolNameSchema = z.enum([
  "wolf_chat",
  "wolf_kill",
  "seer_check",
  "witch_act",
  "hunter_shoot",
  "day_speak",
  "cast_vote",
  "last_words",
]);
export type ToolName = z.infer<typeof ToolNameSchema>;

export const SpeechMessagesSchema = z
  .array(z.string().trim().min(1))
  .min(1);

export const ActionSchema = z.discriminatedUnion("tool", [
  z.object({
    tool: z.literal("wolf_chat"),
    message: z.string().trim().min(1).optional(),
    messages: SpeechMessagesSchema.optional(),
    done: z.boolean().optional(),
  }),
  z.object({
    tool: z.literal("wolf_kill"),
    target: SeatIdSchema,
  }),
  z.object({
    tool: z.literal("seer_check"),
    target: SeatIdSchema,
  }),
  z.object({
    tool: z.literal("witch_act"),
    decision: z.enum(["save", "poison", "pass"]),
    target: SeatIdSchema.optional(),
  }),
  z.object({
    tool: z.literal("hunter_shoot"),
    target: SeatIdSchema.nullable(),
  }),
  z.object({
    tool: z.literal("day_speak"),
    message: z.string().trim().min(1).optional(),
    messages: SpeechMessagesSchema.optional(),
    done: z.boolean().optional(),
  }),
  z.object({
    tool: z.literal("cast_vote"),
    target: SeatIdSchema.nullable(),
  }),
  z.object({
    tool: z.literal("last_words"),
    message: z.string().trim().min(1).optional(),
    messages: SpeechMessagesSchema.optional(),
    done: z.boolean().optional(),
  }),
]);
export type Action = z.infer<typeof ActionSchema>;

export type SpeechAction = Extract<
  Action,
  { tool: "wolf_chat" | "day_speak" | "last_words" }
>;

export function isSpeechAction(action: Action): action is SpeechAction {
  return (
    action.tool === "wolf_chat" ||
    action.tool === "day_speak" ||
    action.tool === "last_words"
  );
}

export function extractSpeechMessages(action: SpeechAction): string[] {
  if (action.messages && action.messages.length > 0) {
    return action.messages.map((m) => m.trim()).filter((m) => m.length > 0);
  }
  if (action.message && action.message.trim().length > 0) {
    return [action.message.trim()];
  }
  return [];
}

export const TokenUsageSchema = z.object({
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  cachedInputTokens: z.number().int().nonnegative().optional(),
});
export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const DecisionMetaSchema = z.object({
  model: z.string().optional(),
  usage: TokenUsageSchema.optional(),
  latencyMs: z.number().nonnegative().optional(),
  retries: z.number().int().nonnegative().optional(),
  fallback: z.boolean().optional(),
});
export type DecisionMeta = z.infer<typeof DecisionMetaSchema>;

export const PlayerDecisionSchema = z.object({
  thought: z.string().optional(),
  action: ActionSchema,
  meta: DecisionMetaSchema.optional(),
});
export type PlayerDecision = z.infer<typeof PlayerDecisionSchema>;

export function roleToCamp(role: Role): Camp {
  return role === "werewolf" ? "werewolves" : "villagers";
}

export function isGodRole(role: Role): boolean {
  return role === "seer" || role === "witch" || role === "hunter";
}

export function isNightPhase(phase: Phase): boolean {
  return (
    phase === "Night_WolfChat" ||
    phase === "Night_WolfKill" ||
    phase === "Night_Seer" ||
    phase === "Night_Witch"
  );
}

export function toPublicPhase(phase: Phase): PublicPhase {
  switch (phase) {
    case "Night_WolfChat":
    case "Night_WolfKill":
    case "Night_Seer":
    case "Night_Witch":
      return "Night";
    default:
      return phase;
  }
}
