import { z } from "zod";
import {
  CampSchema,
  DeathCauseSchema,
  PhaseSchema,
  PlayerKindSchema,
  PresetIdSchema,
  RoleSchema,
  SeatIdSchema,
  ToolNameSchema,
  VisibilitySchema,
} from "./types.ts";

const BaseEventFields = {
  seq: z.number().int().positive(),
  day: z.number().int().nonnegative(),
  phase: PhaseSchema,
  timestamp: z.string(),
  visibility: VisibilitySchema,
};

export const GameEventSchema = z.discriminatedUnion("type", [
  z.object({
    ...BaseEventFields,
    type: z.literal("game_started"),
    presetId: PresetIdSchema,
    seatCount: z.number().int().positive(),
    players: z.array(
      z.object({
        seat: SeatIdSchema,
        name: z.string(),
        kind: PlayerKindSchema,
      }),
    ),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("role_assigned"),
    seat: SeatIdSchema,
    role: RoleSchema,
    camp: CampSchema,
    wolfTeammates: z.array(SeatIdSchema).optional(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("phase_changed"),
    from: PhaseSchema,
    to: PhaseSchema,
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("night_started"),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("wolf_chat"),
    seat: SeatIdSchema,
    message: z.string(),
    round: z.number().int().positive(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("wolf_kill_vote"),
    seat: SeatIdSchema,
    target: SeatIdSchema,
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("wolf_kill_decided"),
    target: SeatIdSchema,
    tied: z.boolean(),
    votes: z.record(z.string(), SeatIdSchema),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("seer_checked"),
    seat: SeatIdSchema,
    target: SeatIdSchema,
    alignment: z.enum(["werewolf", "good"]),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("witch_notified"),
    seat: SeatIdSchema,
    wolfTarget: SeatIdSchema.nullable(),
    hasAntidote: z.boolean(),
    hasPoison: z.boolean(),
    canSaveSelf: z.boolean(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("witch_acted"),
    seat: SeatIdSchema,
    decision: z.enum(["save", "poison", "pass"]),
    target: SeatIdSchema.optional(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("dawn_announced"),
    deaths: z.array(SeatIdSchema),
    peaceful: z.boolean(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("player_died"),
    seat: SeatIdSchema,
    cause: DeathCauseSchema,
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("hunter_shot"),
    seat: SeatIdSchema,
    target: SeatIdSchema.nullable(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("last_words"),
    seat: SeatIdSchema,
    message: z.string(),
    context: z.enum(["night1", "exile"]),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("day_speech"),
    seat: SeatIdSchema,
    message: z.string(),
    isPK: z.boolean(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("vote_cast"),
    seat: SeatIdSchema,
    target: SeatIdSchema.nullable(),
    isPK: z.boolean(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("vote_result"),
    isPK: z.boolean(),
    votes: z.array(
      z.object({
        voter: SeatIdSchema,
        target: SeatIdSchema.nullable(),
      }),
    ),
    tally: z.record(z.string(), z.number().int().nonnegative()),
    outcome: z.enum(["exile", "pk", "peaceful"]),
    exiledSeat: SeatIdSchema.optional(),
    pkCandidates: z.array(SeatIdSchema).optional(),
    requiredVotes: z.number().int().positive().optional(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("player_thought"),
    seat: SeatIdSchema,
    thought: z.string(),
    tool: ToolNameSchema,
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("audit_log"),
    seat: SeatIdSchema.optional(),
    level: z.enum(["info", "warn", "error"]),
    code: z.string(),
    message: z.string(),
    detail: z.unknown().optional(),
  }),
  z.object({
    ...BaseEventFields,
    type: z.literal("game_over"),
    winner: CampSchema,
    reason: z.string(),
    roles: z.array(
      z.object({
        seat: SeatIdSchema,
        role: RoleSchema,
        alive: z.boolean(),
      }),
    ),
  }),
]);

export type GameEvent = z.infer<typeof GameEventSchema>;
export type GameEventType = GameEvent["type"];
