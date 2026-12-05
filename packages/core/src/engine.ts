import {
  extractSpeechMessages,
  roleToCamp,
  type Action,
  type DeathCause,
  type GameEvent,
  type PendingStep,
  type Phase,
  type PlayerKind,
  type PresetId,
  type Role,
  type SeatId,
  type Visibility,
} from "@lupus/protocol";
import { PRESETS, type PresetConfig } from "./presets.ts";
import { nextInt, normalizeSeed, shuffle } from "./rng.ts";
import {
  checkWinCondition,
  getDayVoters,
  getPendingStep,
  getWitchOptions,
  MAX_TURN_MESSAGES,
  validateAction,
} from "./rules.ts";
import {
  cloneGodState,
  createEmptyDayScratch,
  createEmptyNightScratch,
  getAliveRole,
  getAliveSeats,
  getAliveWolves,
  getSeat,
  type GodState,
  type SeatState,
} from "./state.ts";

export class IllegalActionError extends Error {
  constructor(
    public readonly seat: SeatId,
    public readonly phase: Phase,
    message: string,
  ) {
    super(message);
    this.name = "IllegalActionError";
  }
}

export interface PlayerSetup {
  seat?: SeatId;
  name: string;
  kind: PlayerKind;
}

export interface CreateGameOptions {
  gameId?: string;
  presetId: PresetId;
  presetOverride?: Partial<PresetConfig>;
  players: PlayerSetup[];
  seed?: number;
  /**
   * Optional explicit role assignment by seat index (0-based),
   * useful for deterministic tests and reproducible scenarios.
   */
  fixedRoles?: Role[];
  timestamp?: string;
}

export interface ActionSubmission {
  seat: SeatId;
  action: Action;
  thought?: string;
}

export interface StepResult {
  state: GodState;
  events: GameEvent[];
  pending: PendingStep | null;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown
  ? Omit<T, K>
  : never;

type EventPayload = DistributiveOmit<
  GameEvent,
  "seq" | "day" | "phase" | "timestamp" | "visibility"
>;

function emitEvent(
  state: GodState,
  emitted: GameEvent[],
  visibility: Visibility,
  payload: EventPayload,
  timestamp: string,
): GameEvent {
  const event = {
    ...payload,
    seq: state.nextSeq++,
    day: state.day,
    phase: state.phase,
    timestamp,
    visibility,
  } as GameEvent;
  state.events.push(event);
  emitted.push(event);
  return event;
}

function transitionPhase(
  state: GodState,
  emitted: GameEvent[],
  to: Phase,
  timestamp: string,
  visibility: Visibility = { scope: "god" },
): void {
  const from = state.phase;
  if (from === to) return;
  state.phase = to;
  state.turnMessageCount = 0;
  emitEvent(state, emitted, visibility, { type: "phase_changed", from, to }, timestamp);
}

function finalizeGameOver(
  state: GodState,
  emitted: GameEvent[],
  winner: "werewolves" | "villagers",
  reason: string,
  timestamp: string,
): void {
  state.winner = winner;
  state.winReason = reason;
  transitionPhase(state, emitted, "GameOver", timestamp, { scope: "public" });
  emitEvent(
    state,
    emitted,
    { scope: "public" },
    {
      type: "game_over",
      winner,
      reason,
      roles: state.seats.map((s) => ({
        seat: s.seat,
        role: s.role,
        alive: s.alive,
      })),
    },
    timestamp,
  );
}

function startNight(
  state: GodState,
  emitted: GameEvent[],
  nextDay: number,
  timestamp: string,
): void {
  state.day = nextDay;
  state.night = createEmptyNightScratch();
  state.dayState = createEmptyDayScratch();
  state.hunterPending = null;
  state.lastWordsQueue = [];

  const aliveWolves = getAliveWolves(state).map((s) => s.seat);
  const targetPhase: Phase =
    state.preset.maxWolfChatRounds > 0 && aliveWolves.length > 1
      ? "Night_WolfChat"
      : "Night_WolfKill";

  state.night.wolfChatQueue = targetPhase === "Night_WolfChat" ? [...aliveWolves] : [];
  state.night.wolfChatRound = 1;

  transitionPhase(state, emitted, targetPhase, timestamp, { scope: "god" });
  emitEvent(state, emitted, { scope: "public" }, { type: "night_started" }, timestamp);
}

function advanceAfterWolfKill(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  const seer = getAliveRole(state, "seer");
  if (seer) {
    transitionPhase(state, emitted, "Night_Seer", timestamp, { scope: "god" });
    return;
  }
  advanceAfterSeer(state, emitted, timestamp);
}

function advanceAfterSeer(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  const witch = getAliveRole(state, "witch");
  if (witch) {
    transitionPhase(state, emitted, "Night_Witch", timestamp, { scope: "god" });
    const opts = getWitchOptions(state, witch.seat);
    emitEvent(
      state,
      emitted,
      { scope: "player", seat: witch.seat },
      {
        type: "witch_notified",
        seat: witch.seat,
        wolfTarget: opts.saveTarget,
        hasAntidote: state.witch.antidoteAvailable,
        hasPoison: state.witch.poisonAvailable,
        canSaveSelf:
          state.day === 1 && state.preset.witchCanSelfSaveNight1,
      },
      timestamp,
    );
    return;
  }
  resolveNight(state, emitted, timestamp);
}

function startDayDiscuss(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  const seatCount = state.seats.length;
  const startSeat = ((state.day - 1) % seatCount) + 1;
  const ordered: SeatId[] = [];
  for (let offset = 0; offset < seatCount; offset++) {
    const seatNum = ((startSeat - 1 + offset) % seatCount) + 1;
    const seat = getSeat(state, seatNum);
    if (seat?.alive) {
      ordered.push(seat.seat);
    }
  }
  state.dayState = createEmptyDayScratch();
  state.dayState.speakQueue = ordered;
  transitionPhase(state, emitted, "Day_Discuss", timestamp, { scope: "public" });
}

function proceedAfterDawnCheck(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  const win = checkWinCondition(state);
  if (win) {
    finalizeGameOver(state, emitted, win.winner, win.reason, timestamp);
    return;
  }

  if (state.hunterPending) {
    transitionPhase(state, emitted, "Dawn_Hunter", timestamp, { scope: "public" });
    return;
  }

  if (state.lastWordsQueue.length > 0) {
    transitionPhase(state, emitted, "Dawn_LastWords", timestamp, {
      scope: "public",
    });
    return;
  }

  startDayDiscuss(state, emitted, timestamp);
}

function resolveNight(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  const deathsMap = new Map<SeatId, DeathCause>();

  if (state.night.wolfTarget !== null && !state.night.witchSaved) {
    deathsMap.set(state.night.wolfTarget, "wolf_kill");
  }
  if (state.night.witchPoisonTarget !== null) {
    // If both wolf-killed and poisoned (shouldn't happen unless witch poisoned wolf target),
    // poison suppresses hunter shoot per standard werewolf rules.
    deathsMap.set(state.night.witchPoisonTarget, "witch_poison");
  }

  const orderedDeaths = [...deathsMap.entries()].sort((a, b) => a[0] - b[0]);

  for (const [seatId, cause] of orderedDeaths) {
    const seat = getSeat(state, seatId);
    if (seat && seat.alive) {
      seat.alive = false;
      seat.deathCause = cause;
      seat.diedOnDay = state.day;
      emitEvent(
        state,
        emitted,
        { scope: "god" },
        { type: "player_died", seat: seatId, cause },
        timestamp,
      );
    }
  }

  const deathSeats = orderedDeaths.map(([seatId]) => seatId);
  emitEvent(
    state,
    emitted,
    { scope: "public" },
    {
      type: "dawn_announced",
      deaths: deathSeats,
      peaceful: deathSeats.length === 0,
    },
    timestamp,
  );

  // Queue Night 1 last words (for night-1 deaths only)
  if (state.day === 1 && state.preset.night1HasLastWords && deathSeats.length > 0) {
    state.lastWordsQueue = deathSeats.map((seat) => ({
      seat,
      context: "night1",
    }));
  }

  // Check if a non-poisoned hunter died tonight
  const killedHunter = orderedDeaths.find(([seatId, cause]) => {
    const seat = getSeat(state, seatId);
    return seat?.role === "hunter" && cause === "wolf_kill";
  });
  if (killedHunter) {
    state.hunterPending = { seat: killedHunter[0], context: "dawn" };
  }

  proceedAfterDawnCheck(state, emitted, timestamp);
}

function proceedAfterDayExileResolution(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  if (state.hunterPending) {
    transitionPhase(state, emitted, "Day_Hunter", timestamp, { scope: "public" });
    return;
  }

  const win = checkWinCondition(state);
  if (win) {
    finalizeGameOver(state, emitted, win.winner, win.reason, timestamp);
    return;
  }

  startNight(state, emitted, state.day + 1, timestamp);
}

function resolveDayVotes(
  state: GodState,
  emitted: GameEvent[],
  timestamp: string,
): void {
  const isPK = state.dayState.isPK;
  const voters = getDayVoters(state);
  const votesList = voters.map((voter) => ({
    voter,
    target: state.dayState.votes[String(voter)] ?? null,
  }));

  const tally: Record<string, number> = {};
  for (const { target } of votesList) {
    if (target !== null) {
      const key = String(target);
      tally[key] = (tally[key] ?? 0) + 1;
    }
  }

  let maxVotes = 0;
  let topCandidates: SeatId[] = [];
  for (const [seatKey, count] of Object.entries(tally)) {
    const seatId = Number(seatKey);
    if (count > maxVotes) {
      maxVotes = count;
      topCandidates = [seatId];
    } else if (count === maxVotes) {
      topCandidates.push(seatId);
    }
  }
  topCandidates.sort((a, b) => a - b);

  const requireHalf = state.preset.dayVoteRequireHalf;
  const requiredVotes = requireHalf ? Math.ceil(voters.length / 2) : undefined;

  // All abstained
  if (maxVotes === 0 || topCandidates.length === 0) {
    emitEvent(
      state,
      emitted,
      { scope: "public" },
      {
        type: "vote_result",
        isPK,
        votes: votesList,
        tally,
        outcome: "peaceful",
        ...(requiredVotes !== undefined ? { requiredVotes } : {}),
      },
      timestamp,
    );
    startNight(state, emitted, state.day + 1, timestamp);
    return;
  }

  // Tie
  if (topCandidates.length > 1) {
    if (!isPK) {
      emitEvent(
        state,
        emitted,
        { scope: "public" },
        {
          type: "vote_result",
          isPK: false,
          votes: votesList,
          tally,
          outcome: "pk",
          pkCandidates: topCandidates,
          ...(requiredVotes !== undefined ? { requiredVotes } : {}),
        },
        timestamp,
      );
      state.dayState.isPK = true;
      state.dayState.pkCandidates = topCandidates;
      state.dayState.speakQueue = [...topCandidates];
      state.dayState.votes = {};
      transitionPhase(state, emitted, "Day_PK_Discuss", timestamp, {
        scope: "public",
      });
      return;
    }

    // Second tie in PK -> peaceful day
    emitEvent(
      state,
      emitted,
      { scope: "public" },
      {
        type: "vote_result",
        isPK: true,
        votes: votesList,
        tally,
        outcome: "peaceful",
        ...(requiredVotes !== undefined ? { requiredVotes } : {}),
      },
      timestamp,
    );
    startNight(state, emitted, state.day + 1, timestamp);
    return;
  }

  // Unique top candidate did not reach half of voters -> peaceful day
  if (requireHalf && maxVotes < requiredVotes!) {
    emitEvent(
      state,
      emitted,
      { scope: "public" },
      {
        type: "vote_result",
        isPK,
        votes: votesList,
        tally,
        outcome: "peaceful",
        requiredVotes,
      },
      timestamp,
    );
    startNight(state, emitted, state.day + 1, timestamp);
    return;
  }

  // Unique top candidate (and meets half-vote threshold when required) -> exiled
  const exiledSeat = topCandidates[0]!;
  state.dayState.exiledSeat = exiledSeat;
  const seatObj = getSeat(state, exiledSeat)!;
  seatObj.alive = false;
  seatObj.deathCause = "day_exile";
  seatObj.diedOnDay = state.day;

  emitEvent(
    state,
    emitted,
    { scope: "public" },
    {
      type: "vote_result",
      isPK,
      votes: votesList,
      tally,
      outcome: "exile",
      exiledSeat,
      ...(requiredVotes !== undefined ? { requiredVotes } : {}),
    },
    timestamp,
  );
  emitEvent(
    state,
    emitted,
    { scope: "god" },
    { type: "player_died", seat: exiledSeat, cause: "day_exile" },
    timestamp,
  );

  const win = checkWinCondition(state);
  if (win) {
    finalizeGameOver(state, emitted, win.winner, win.reason, timestamp);
    return;
  }

  if (seatObj.role === "hunter") {
    state.hunterPending = { seat: exiledSeat, context: "day" };
  }

  if (state.preset.exileHasLastWords) {
    state.lastWordsQueue = [{ seat: exiledSeat, context: "exile" }];
    transitionPhase(state, emitted, "Day_LastWords", timestamp, {
      scope: "public",
    });
    return;
  }

  proceedAfterDayExileResolution(state, emitted, timestamp);
}

export function createGame(options: CreateGameOptions): StepResult {
  const basePreset = PRESETS[options.presetId];
  const preset: PresetConfig = {
    ...basePreset,
    ...options.presetOverride,
    id: options.presetId,
  };

  if (options.players.length !== preset.roles.length) {
    throw new Error(
      `Preset "${preset.id}" requires ${preset.roles.length} players, got ${options.players.length}.`,
    );
  }

  const seed = normalizeSeed(options.seed ?? Date.now());
  let rngState = seed;
  let assignedRoles: Role[];

  if (options.fixedRoles) {
    if (options.fixedRoles.length !== preset.roles.length) {
      throw new Error(
        `fixedRoles length (${options.fixedRoles.length}) must match preset role count (${preset.roles.length}).`,
      );
    }
    assignedRoles = [...options.fixedRoles];
  } else {
    const shuffled = shuffle(preset.roles, rngState);
    assignedRoles = shuffled.items;
    rngState = shuffled.nextState;
  }

  const seats: SeatState[] = options.players.map((p, idx) => {
    const role = assignedRoles[idx]!;
    return {
      seat: p.seat ?? idx + 1,
      name: p.name,
      kind: p.kind,
      role,
      camp: roleToCamp(role),
      alive: true,
    };
  });

  const gameId = options.gameId ?? `lupus-${seed.toString(16)}`;
  const timestamp = options.timestamp ?? new Date().toISOString();

  const state: GodState = {
    gameId,
    preset,
    seed,
    rngState,
    day: 0,
    phase: "Setup",
    seats,
    witch: {
      antidoteAvailable: true,
      poisonAvailable: true,
    },
    night: createEmptyNightScratch(),
    dayState: createEmptyDayScratch(),
    lastWordsQueue: [],
    hunterPending: null,
    turnMessageCount: 0,
    events: [],
    nextSeq: 1,
  };

  const emitted: GameEvent[] = [];

  emitEvent(
    state,
    emitted,
    { scope: "public" },
    {
      type: "game_started",
      presetId: preset.id,
      seatCount: seats.length,
      players: seats.map((s) => ({
        seat: s.seat,
        name: s.name,
        kind: s.kind,
      })),
    },
    timestamp,
  );

  const wolfSeats = seats
    .filter((s) => s.role === "werewolf")
    .map((s) => s.seat);

  for (const s of seats) {
    emitEvent(
      state,
      emitted,
      { scope: "player", seat: s.seat },
      {
        type: "role_assigned",
        seat: s.seat,
        role: s.role,
        camp: s.camp,
        wolfTeammates:
          s.role === "werewolf"
            ? wolfSeats.filter((w) => w !== s.seat)
            : undefined,
      },
      timestamp,
    );
  }

  startNight(state, emitted, 1, timestamp);

  return {
    state,
    events: emitted,
    pending: getPendingStep(state),
  };
}

export function step(
  prevState: GodState,
  submission: ActionSubmission,
  options?: { timestamp?: string },
): StepResult {
  const validation = validateAction(prevState, submission.seat, submission.action);
  if (!validation.ok) {
    throw new IllegalActionError(
      submission.seat,
      prevState.phase,
      validation.error,
    );
  }

  const state = cloneGodState(prevState);
  const emitted: GameEvent[] = [];
  const timestamp = options?.timestamp ?? new Date().toISOString();

  if (submission.thought && submission.thought.trim().length > 0) {
    emitEvent(
      state,
      emitted,
      { scope: "player", seat: submission.seat },
      {
        type: "player_thought",
        seat: submission.seat,
        thought: submission.thought.trim(),
        tool: submission.action.tool,
      },
      timestamp,
    );
  }

  const { action, seat } = submission;

  switch (action.tool) {
    case "wolf_chat": {
      const msgs = extractSpeechMessages(action);
      for (const message of msgs) {
        emitEvent(
          state,
          emitted,
          { scope: "wolves" },
          {
            type: "wolf_chat",
            seat,
            message,
            round: state.night.wolfChatRound,
          },
          timestamp,
        );
      }
      state.turnMessageCount += msgs.length;
      const shouldFinish =
        (action.done ?? true) || state.turnMessageCount >= MAX_TURN_MESSAGES;

      if (shouldFinish) {
        state.turnMessageCount = 0;
        state.night.wolfChatQueue.shift();

        if (state.night.wolfChatQueue.length === 0) {
          if (state.night.wolfChatRound < state.preset.maxWolfChatRounds) {
            state.night.wolfChatRound += 1;
            state.night.wolfChatQueue = getAliveWolves(state).map((s) => s.seat);
          } else {
            transitionPhase(state, emitted, "Night_WolfKill", timestamp, {
              scope: "god",
            });
          }
        }
      }
      break;
    }

    case "wolf_kill": {
      state.night.wolfKillVotes[String(seat)] = action.target;
      emitEvent(
        state,
        emitted,
        { scope: "wolves" },
        {
          type: "wolf_kill_vote",
          seat,
          target: action.target,
        },
        timestamp,
      );

      const aliveWolves = getAliveWolves(state).map((s) => s.seat);
      const allSubmitted = aliveWolves.every(
        (w) => state.night.wolfKillVotes[String(w)] !== undefined,
      );

      if (allSubmitted) {
        const counts = new Map<SeatId, number>();
        for (const w of aliveWolves) {
          const target = state.night.wolfKillVotes[String(w)]!;
          counts.set(target, (counts.get(target) ?? 0) + 1);
        }
        let maxCount = 0;
        let topTargets: SeatId[] = [];
        for (const [target, count] of counts.entries()) {
          if (count > maxCount) {
            maxCount = count;
            topTargets = [target];
          } else if (count === maxCount) {
            topTargets.push(target);
          }
        }
        topTargets.sort((a, b) => a - b);

        let chosenTarget: SeatId;
        const tied = topTargets.length > 1;
        if (tied) {
          const pick = nextInt(state.rngState, topTargets.length);
          state.rngState = pick.nextState;
          chosenTarget = topTargets[pick.value]!;
        } else {
          chosenTarget = topTargets[0]!;
        }

        state.night.wolfTarget = chosenTarget;
        emitEvent(
          state,
          emitted,
          { scope: "wolves" },
          {
            type: "wolf_kill_decided",
            target: chosenTarget,
            tied,
            votes: { ...state.night.wolfKillVotes },
          },
          timestamp,
        );

        advanceAfterWolfKill(state, emitted, timestamp);
      }
      break;
    }

    case "seer_check": {
      const targetSeat = getSeat(state, action.target)!;
      const alignment = targetSeat.role === "werewolf" ? "werewolf" : "good";
      emitEvent(
        state,
        emitted,
        { scope: "player", seat },
        {
          type: "seer_checked",
          seat,
          target: action.target,
          alignment,
        },
        timestamp,
      );
      advanceAfterSeer(state, emitted, timestamp);
      break;
    }

    case "witch_act": {
      if (action.decision === "save") {
        state.witch.antidoteAvailable = false;
        state.night.witchSaved = true;
        emitEvent(
          state,
          emitted,
          { scope: "player", seat },
          {
            type: "witch_acted",
            seat,
            decision: "save",
            target: state.night.wolfTarget ?? undefined,
          },
          timestamp,
        );
      } else if (action.decision === "poison" && action.target !== undefined) {
        state.witch.poisonAvailable = false;
        state.night.witchPoisonTarget = action.target;
        emitEvent(
          state,
          emitted,
          { scope: "player", seat },
          {
            type: "witch_acted",
            seat,
            decision: "poison",
            target: action.target,
          },
          timestamp,
        );
      } else {
        emitEvent(
          state,
          emitted,
          { scope: "player", seat },
          {
            type: "witch_acted",
            seat,
            decision: "pass",
          },
          timestamp,
        );
      }

      resolveNight(state, emitted, timestamp);
      break;
    }

    case "hunter_shoot": {
      const context = state.hunterPending!.context;
      state.hunterPending = null;

      emitEvent(
        state,
        emitted,
        { scope: "public" },
        {
          type: "hunter_shot",
          seat,
          target: action.target,
        },
        timestamp,
      );

      if (action.target !== null) {
        const targetSeat = getSeat(state, action.target)!;
        targetSeat.alive = false;
        targetSeat.deathCause = "hunter_shoot";
        targetSeat.diedOnDay = state.day;
        emitEvent(
          state,
          emitted,
          { scope: "god" },
          {
            type: "player_died",
            seat: action.target,
            cause: "hunter_shoot",
          },
          timestamp,
        );
      }

      if (context === "dawn") {
        proceedAfterDawnCheck(state, emitted, timestamp);
      } else {
        proceedAfterDayExileResolution(state, emitted, timestamp);
      }
      break;
    }

    case "last_words": {
      const entry = state.lastWordsQueue[0]!;
      const msgs = extractSpeechMessages(action);
      for (const message of msgs) {
        emitEvent(
          state,
          emitted,
          { scope: "public" },
          {
            type: "last_words",
            seat,
            message,
            context: entry.context,
          },
          timestamp,
        );
      }
      state.turnMessageCount += msgs.length;
      const shouldFinish =
        (action.done ?? true) || state.turnMessageCount >= MAX_TURN_MESSAGES;

      if (shouldFinish) {
        state.turnMessageCount = 0;
        state.lastWordsQueue.shift();

        if (state.phase === "Dawn_LastWords") {
          if (state.lastWordsQueue.length === 0) {
            startDayDiscuss(state, emitted, timestamp);
          }
        } else if (state.phase === "Day_LastWords") {
          proceedAfterDayExileResolution(state, emitted, timestamp);
        }
      }
      break;
    }

    case "day_speak": {
      const isPK = state.phase === "Day_PK_Discuss";
      const msgs = extractSpeechMessages(action);
      for (const message of msgs) {
        emitEvent(
          state,
          emitted,
          { scope: "public" },
          {
            type: "day_speech",
            seat,
            message,
            isPK,
          },
          timestamp,
        );
      }
      state.turnMessageCount += msgs.length;
      const shouldFinish =
        (action.done ?? true) || state.turnMessageCount >= MAX_TURN_MESSAGES;

      if (shouldFinish) {
        state.turnMessageCount = 0;
        state.dayState.speakQueue.shift();

        if (state.dayState.speakQueue.length === 0) {
          const nextPhase: Phase = isPK ? "Day_PK_Vote" : "Day_Vote";
          state.dayState.votes = {};
          transitionPhase(state, emitted, nextPhase, timestamp, {
            scope: "public",
          });
        }
      }
      break;
    }

    case "cast_vote": {
      const isPK = state.phase === "Day_PK_Vote";
      state.dayState.votes[String(seat)] = action.target;
      emitEvent(
        state,
        emitted,
        { scope: "god" },
        {
          type: "vote_cast",
          seat,
          target: action.target,
          isPK,
        },
        timestamp,
      );

      const voters = getDayVoters(state);
      const allVoted = voters.every(
        (v) => state.dayState.votes[String(v)] !== undefined,
      );
      if (allVoted) {
        resolveDayVotes(state, emitted, timestamp);
      }
      break;
    }
  }

  return {
    state,
    events: emitted,
    pending: getPendingStep(state),
  };
}

export function appendAuditEvent(
  prevState: GodState,
  audit: {
    seat?: SeatId;
    level: "info" | "warn" | "error";
    code: string;
    message: string;
    detail?: unknown;
  },
  timestamp?: string,
): { state: GodState; event: GameEvent } {
  const state = cloneGodState(prevState);
  const emitted: GameEvent[] = [];
  const event = emitEvent(
    state,
    emitted,
    { scope: "god" },
    {
      type: "audit_log",
      seat: audit.seat,
      level: audit.level,
      code: audit.code,
      message: audit.message,
      detail: audit.detail,
    },
    timestamp ?? new Date().toISOString(),
  );
  return { state, event };
}
