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

export const PresetIdSchema = z.enum(["6p-standard", "9p-standard"]);
export type PresetId = z.infer<typeof PresetIdSchema>;

export const VisibilitySchema = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("public") }),
  z.object({ scope: z.literal("wolves") }),
  z.object({ scope: z.literal("player"), seat: SeatIdSchema }),
  z.object({ scope: z.literal("god") }),
]);
export type Visibility = z.infer<typeof VisibilitySchema>;

/**
 * Canonical snake_case tool / action names used by both the core FSM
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

export const ActionSchema = z.discriminatedUnion("tool", [
  z.object({
    tool: z.literal("wolf_chat"),
    message: z.string().min(1),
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
    message: z.string().min(1),
  }),
  z.object({
    tool: z.literal("cast_vote"),
    target: SeatIdSchema.nullable(),
  }),
  z.object({
    tool: z.literal("last_words"),
    message: z.string().min(1),
  }),
]);
export type Action = z.infer<typeof ActionSchema>;

export const PlayerDecisionSchema = z.object({
  thought: z.string().optional(),
  speech: z.string().optional(),
  action: ActionSchema,
});
export type PlayerDecision = z.infer<typeof PlayerDecisionSchema>;
