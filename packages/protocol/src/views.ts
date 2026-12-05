import type {
  Camp,
  DeathCause,
  Phase,
  PlayerKind,
  PresetId,
  PublicPhase,
  Role,
  SeatId,
  ToolName,
} from "./types.ts";
import type { GameEvent } from "./events.ts";

export interface WitchOptions {
  canSave: boolean;
  saveTarget: SeatId | null;
  canPoison: boolean;
  poisonTargets: SeatId[];
}

export interface PendingAction {
  seat: SeatId;
  tool: ToolName;
  legalTargets?: SeatId[];
  allowNullTarget?: boolean;
  witchOptions?: WitchOptions;
  /** Number of chat messages already emitted by this seat in the current speech turn. */
  turnMessageCount?: number;
  /** Maximum messages allowed in one speech turn before automatically passing the turn. */
  maxTurnMessages?: number;
  promptHint: string;
}

export interface PendingStep {
  mode: "sequential" | "concurrent";
  phase: Phase;
  day: number;
  actions: PendingAction[];
}

export interface PublicSeatInfo {
  seat: SeatId;
  name: string;
  kind: PlayerKind;
  alive: boolean;
}

export interface GodSeatInfo extends PublicSeatInfo {
  role: Role;
  camp: Camp;
  deathCause?: DeathCause;
  diedOnDay?: number;
}

export interface PlayerSelfInfo {
  seat: SeatId;
  name: string;
  role: Role;
  camp: Camp;
  alive: boolean;
  wolfTeammates?: SeatId[];
  witchPotions?: {
    antidote: boolean;
    poison: boolean;
  };
}

export interface PlayerView {
  perspective: { scope: "player"; seat: SeatId };
  gameId: string;
  presetId: PresetId;
  day: number;
  phase: Phase | PublicPhase;
  self: PlayerSelfInfo;
  seats: Array<PublicSeatInfo | GodSeatInfo>;
  events: GameEvent[];
  /** True once the player is eliminated with no pending post-death actions (unlocks roles & non-thought events). */
  deadSpectator?: boolean;
  pendingAction?: PendingAction;
  winner?: Camp;
  winReason?: string;
}

export interface PublicView {
  perspective: { scope: "public" };
  gameId: string;
  presetId: PresetId;
  day: number;
  phase: PublicPhase;
  seats: PublicSeatInfo[];
  events: GameEvent[];
  winner?: Camp;
  winReason?: string;
}

export interface GodView {
  perspective: { scope: "god" };
  gameId: string;
  presetId: PresetId;
  day: number;
  phase: Phase;
  seats: GodSeatInfo[];
  events: GameEvent[];
  pending: PendingStep | null;
  winner?: Camp;
  winReason?: string;
}

export type Perspective =
  | { scope: "god" }
  | { scope: "public" }
  | { scope: "player"; seat: SeatId };
