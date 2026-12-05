import type {
  Camp,
  DeathCause,
  GameEvent,
  Phase,
  PlayerKind,
  Role,
  SeatId,
} from "@lupus/protocol";
import type { PresetConfig } from "./presets.ts";

export interface SeatState {
  seat: SeatId;
  name: string;
  kind: PlayerKind;
  role: Role;
  camp: Camp;
  alive: boolean;
  deathCause?: DeathCause;
  diedOnDay?: number;
}

export interface NightScratch {
  wolfChatQueue: SeatId[];
  wolfChatRound: number;
  wolfKillVotes: Record<string, SeatId>;
  wolfTarget: SeatId | null;
  witchSaved: boolean;
  witchPoisonTarget: SeatId | null;
}

export interface DayScratch {
  speakQueue: SeatId[];
  votes: Record<string, SeatId | null>;
  pkCandidates: SeatId[];
  isPK: boolean;
  exiledSeat: SeatId | null;
}

export interface LastWordsEntry {
  seat: SeatId;
  context: "night1" | "exile";
}

export interface HunterPending {
  seat: SeatId;
  context: "dawn" | "day";
}

export interface GodState {
  gameId: string;
  preset: PresetConfig;
  seed: number;
  rngState: number;
  day: number;
  phase: Phase;
  seats: SeatState[];
  witch: {
    antidoteAvailable: boolean;
    poisonAvailable: boolean;
  };
  night: NightScratch;
  dayState: DayScratch;
  lastWordsQueue: LastWordsEntry[];
  hunterPending: HunterPending | null;
  /** Number of messages already sent by the current active speaker in this turn. */
  turnMessageCount: number;
  events: GameEvent[];
  nextSeq: number;
  winner?: Camp;
  winReason?: string;
}

export function createEmptyNightScratch(): NightScratch {
  return {
    wolfChatQueue: [],
    wolfChatRound: 1,
    wolfKillVotes: {},
    wolfTarget: null,
    witchSaved: false,
    witchPoisonTarget: null,
  };
}

export function createEmptyDayScratch(): DayScratch {
  return {
    speakQueue: [],
    votes: {},
    pkCandidates: [],
    isPK: false,
    exiledSeat: null,
  };
}

export function cloneGodState(state: GodState): GodState {
  return {
    ...state,
    seats: state.seats.map((s) => ({ ...s })),
    witch: { ...state.witch },
    night: {
      ...state.night,
      wolfChatQueue: [...state.night.wolfChatQueue],
      wolfKillVotes: { ...state.night.wolfKillVotes },
    },
    dayState: {
      ...state.dayState,
      speakQueue: [...state.dayState.speakQueue],
      votes: { ...state.dayState.votes },
      pkCandidates: [...state.dayState.pkCandidates],
    },
    lastWordsQueue: state.lastWordsQueue.map((item) => ({ ...item })),
    hunterPending: state.hunterPending ? { ...state.hunterPending } : null,
    events: [...state.events],
  };
}

export function getSeat(state: GodState, seat: SeatId): SeatState | undefined {
  return state.seats.find((s) => s.seat === seat);
}

export function getAliveSeats(state: GodState): SeatState[] {
  return state.seats.filter((s) => s.alive);
}

export function getAliveWolves(state: GodState): SeatState[] {
  return state.seats.filter((s) => s.alive && s.role === "werewolf");
}

export function getAliveRole(state: GodState, role: Role): SeatState | undefined {
  return state.seats.find((s) => s.alive && s.role === role);
}
