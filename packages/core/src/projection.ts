import {
  toPublicPhase,
  type GameEvent,
  type GodSeatInfo,
  type GodView,
  type Perspective,
  type PlayerView,
  type PublicSeatInfo,
  type PublicView,
  type SeatId,
} from "@lupus/protocol";
import { getPendingStep } from "./rules.ts";
import { getSeat, type GodState } from "./state.ts";

export function isPlayerDeadSpectator(state: GodState, seat: SeatId): boolean {
  const seatObj = getSeat(state, seat);
  if (!seatObj || seatObj.alive) {
    return false;
  }
  if (state.hunterPending?.seat === seat) {
    return false;
  }
  if (state.lastWordsQueue.some((entry) => entry.seat === seat)) {
    return false;
  }
  return true;
}

export function isEventVisible(
  event: GameEvent,
  perspective: Perspective,
  state: GodState,
): boolean {
  if (perspective.scope === "god") {
    return true;
  }

  if (
    perspective.scope === "player" &&
    isPlayerDeadSpectator(state, perspective.seat)
  ) {
    return event.type !== "player_thought";
  }

  const vis = event.visibility;
  if (vis.scope === "public") {
    return true;
  }

  if (perspective.scope === "public") {
    return false;
  }

  // perspective.scope === "player"
  if (vis.scope === "player") {
    return vis.seat === perspective.seat;
  }

  if (vis.scope === "wolves") {
    const seatObj = getSeat(state, perspective.seat);
    return seatObj?.role === "werewolf";
  }

  return false;
}

function toPublicSeats(state: GodState): PublicSeatInfo[] {
  return state.seats.map((s) => ({
    seat: s.seat,
    name: s.name,
    kind: s.kind,
    alive: s.alive,
  }));
}

function toGodSeats(state: GodState): GodSeatInfo[] {
  return state.seats.map((s) => ({
    seat: s.seat,
    name: s.name,
    kind: s.kind,
    alive: s.alive,
    role: s.role,
    camp: s.camp,
    deathCause: s.deathCause,
    diedOnDay: s.diedOnDay,
  }));
}

export function projectGodView(state: GodState): GodView {
  return {
    perspective: { scope: "god" },
    gameId: state.gameId,
    presetId: state.preset.id,
    day: state.day,
    phase: state.phase,
    seats: toGodSeats(state),
    events: [...state.events],
    pending: getPendingStep(state),
    winner: state.winner,
    winReason: state.winReason,
  };
}

export function projectPublicView(state: GodState): PublicView {
  const perspective: Perspective = { scope: "public" };
  return {
    perspective,
    gameId: state.gameId,
    presetId: state.preset.id,
    day: state.day,
    phase: toPublicPhase(state.phase),
    seats: toPublicSeats(state),
    events: state.events.filter((e) => isEventVisible(e, perspective, state)),
    winner: state.winner,
    winReason: state.winReason,
  };
}

export function projectPlayerView(state: GodState, seat: SeatId): PlayerView {
  const seatObj = getSeat(state, seat);
  if (!seatObj) {
    throw new Error(`Seat ${seat} does not exist in game ${state.gameId}`);
  }

  const perspective: Perspective = { scope: "player", seat };
  const deadSpectator = isPlayerDeadSpectator(state, seat);
  const pending = getPendingStep(state);
  const pendingAction = pending?.actions.find((a) => a.seat === seat);

  const wolfTeammates =
    seatObj.role === "werewolf"
      ? state.seats
          .filter((s) => s.role === "werewolf" && s.seat !== seat)
          .map((s) => s.seat)
      : undefined;

  const witchPotions =
    seatObj.role === "witch"
      ? {
          antidote: state.witch.antidoteAvailable,
          poison: state.witch.poisonAvailable,
        }
      : undefined;

  return {
    perspective,
    gameId: state.gameId,
    presetId: state.preset.id,
    day: state.day,
    phase: deadSpectator ? state.phase : toPublicPhase(state.phase),
    self: {
      seat: seatObj.seat,
      name: seatObj.name,
      role: seatObj.role,
      camp: seatObj.camp,
      alive: seatObj.alive,
      wolfTeammates,
      witchPotions,
    },
    seats: deadSpectator ? toGodSeats(state) : toPublicSeats(state),
    events: state.events.filter((e) => isEventVisible(e, perspective, state)),
    ...(deadSpectator ? { deadSpectator: true } : {}),
    pendingAction,
    winner: state.winner,
    winReason: state.winReason,
  };
}

export function projectView(
  state: GodState,
  perspective: { scope: "god" },
): GodView;
export function projectView(
  state: GodState,
  perspective: { scope: "public" },
): PublicView;
export function projectView(
  state: GodState,
  perspective: { scope: "player"; seat: SeatId },
): PlayerView;
export function projectView(
  state: GodState,
  perspective: Perspective,
): GodView | PublicView | PlayerView;
export function projectView(
  state: GodState,
  perspective: Perspective,
): GodView | PublicView | PlayerView {
  if (perspective.scope === "god") {
    return projectGodView(state);
  }
  if (perspective.scope === "public") {
    return projectPublicView(state);
  }
  return projectPlayerView(state, perspective.seat);
}
