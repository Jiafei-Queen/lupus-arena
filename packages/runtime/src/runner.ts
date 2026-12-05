import {
  appendAuditEvent,
  createGame,
  getFallbackAction,
  getPendingStep,
  projectGodView,
  projectPlayerView,
  projectPublicView,
  step,
  validateAction,
  type CreateGameOptions,
  type GodState,
} from "@lupus/core";
import type {
  Camp,
  GameEvent,
  GodView,
  PendingStep,
  Phase,
  PlayerDecision,
  PlayerView,
  PublicView,
  SeatId,
} from "@lupus/protocol";
import type { ControllerContext, PlayerController } from "./controller.ts";
import { MemoryEventStore, type EventStore } from "./store.ts";

export type RuntimeEvent =
  | { type: "game_event"; event: GameEvent }
  | { type: "thought_delta"; seat: SeatId; delta: string }
  | { type: "awaiting_action"; pending: PendingStep }
  | { type: "state_updated"; day: number; phase: Phase; winner?: Camp };

export type RuntimeListener = (event: RuntimeEvent) => void;

export interface GameRunnerOptions {
  game: Omit<CreateGameOptions, "players">;
  controllers: PlayerController[];
  store?: EventStore;
}

export class GameRunner {
  private state: GodState;
  private readonly controllers = new Map<SeatId, PlayerController>();
  private readonly store: EventStore;
  private readonly listeners = new Set<RuntimeListener>();
  private storeInitialized = false;
  private paused = false;
  private pauseResolvers: Array<() => void> = [];

  constructor(options: GameRunnerOptions) {
    const sorted = [...options.controllers].sort((a, b) => a.seat - b.seat);
    for (const controller of sorted) {
      this.controllers.set(controller.seat, controller);
    }

    const initial = createGame({
      ...options.game,
      players: sorted.map((c) => ({
        seat: c.seat,
        name: c.label,
        kind: c.kind,
      })),
    });

    this.state = initial.state;
    this.store = options.store ?? new MemoryEventStore();
  }

  get gameId(): string {
    return this.state.gameId;
  }

  get isFinished(): boolean {
    return this.state.phase === "GameOver";
  }

  get isPaused(): boolean {
    return this.paused;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    const resolvers = this.pauseResolvers.splice(0);
    for (const resolve of resolvers) {
      resolve();
    }
  }

  private async waitIfPaused(abortSignal?: AbortSignal): Promise<void> {
    if (!this.paused) return;
    await new Promise<void>((resolve, reject) => {
      if (abortSignal?.aborted) {
        reject(new Error("Aborted"));
        return;
      }
      const onResume = () => {
        abortSignal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        this.pauseResolvers = this.pauseResolvers.filter((r) => r !== onResume);
        reject(new Error("Aborted"));
      };
      this.pauseResolvers.push(onResume);
      abortSignal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  subscribe(listener: RuntimeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private broadcast(event: RuntimeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  getGodView(): GodView {
    return projectGodView(this.state);
  }

  getPublicView(): PublicView {
    return projectPublicView(this.state);
  }

  getPlayerView(seat: SeatId): PlayerView {
    return projectPlayerView(this.state, seat);
  }

  private async ensureStoreInitialized(): Promise<void> {
    if (this.storeInitialized) return;
    this.storeInitialized = true;
    await this.store.init({
      gameId: this.state.gameId,
      presetId: this.state.preset.id,
      seed: this.state.seed,
      createdAt:
        this.state.events[0]?.timestamp ?? new Date().toISOString(),
      players: this.state.seats.map((s) => ({
        seat: s.seat,
        name: s.name,
        kind: s.kind,
      })),
    });
    await this.store.append(this.state.events);
    for (const ev of this.state.events) {
      this.broadcast({ type: "game_event", event: ev });
    }
    this.broadcast({
      type: "state_updated",
      day: this.state.day,
      phase: this.state.phase,
      winner: this.state.winner,
    });
  }

  private async recordAudit(
    seat: SeatId,
    audit: {
      level: "info" | "warn" | "error";
      code: string;
      message: string;
      detail?: unknown;
    },
  ): Promise<void> {
    const res = appendAuditEvent(this.state, { seat, ...audit });
    this.state = res.state;
    await this.store.append([res.event]);
    this.broadcast({ type: "game_event", event: res.event });
  }

  private async collectDecision(
    seat: SeatId,
    snapshotState: GodState,
    abortSignal?: AbortSignal,
  ): Promise<{ seat: SeatId; decision: PlayerDecision }> {
    const controller = this.controllers.get(seat);
    if (!controller) {
      throw new Error(`No PlayerController registered for seat ${seat}`);
    }

    const view = projectPlayerView(snapshotState, seat);
    const pendingAudits: Array<{
      level: "warn" | "error";
      code: string;
      message: string;
      detail?: unknown;
    }> = [];

    const ctx: ControllerContext = {
      validate: (action) => validateAction(snapshotState, seat, action),
      fallback: () => getFallbackAction(snapshotState, seat),
      onThoughtDelta: (delta) => {
        this.broadcast({ type: "thought_delta", seat, delta });
      },
      onAudit: (audit) => {
        pendingAudits.push(audit);
      },
      abortSignal,
    };

    const decision = await controller.decide(view, ctx);

    for (const audit of pendingAudits) {
      await this.recordAudit(seat, audit);
    }

    return { seat, decision };
  }

  /**
   * Executes one FSM step (either a single sequential turn or a concurrent batch).
   * Returns true if a step was executed, false if the game is already over.
   */
  async stepOnce(abortSignal?: AbortSignal): Promise<boolean> {
    await this.ensureStoreInitialized();
    await this.waitIfPaused(abortSignal);

    const pending = getPendingStep(this.state);
    if (!pending) {
      return false;
    }

    this.broadcast({ type: "awaiting_action", pending });

    const snapshot = this.state;
    const collected: Array<{ seat: SeatId; decision: PlayerDecision }> =
      pending.mode === "concurrent"
        ? await Promise.all(
            pending.actions.map((a) =>
              this.collectDecision(a.seat, snapshot, abortSignal),
            ),
          )
        : [
            await this.collectDecision(
              pending.actions[0]!.seat,
              snapshot,
              abortSignal,
            ),
          ];

    // Apply in deterministic seat order
    collected.sort((a, b) => a.seat - b.seat);

    for (const { seat, decision } of collected) {
      const validation = validateAction(this.state, seat, decision.action);
      let finalAction = decision.action;
      let finalThought = decision.thought;

      if (!validation.ok) {
        await this.recordAudit(seat, {
          level: "error",
          code: "RUNTIME_SAFETY_FALLBACK",
          message: `Controller returned illegal action (${validation.error}); applying fallback.`,
          detail: { action: decision.action },
        });
        finalAction = getFallbackAction(this.state, seat);
      }

      const result = step(this.state, {
        seat,
        action: finalAction,
        thought: finalThought,
      });
      this.state = result.state;
      await this.store.append(result.events);
      for (const ev of result.events) {
        this.broadcast({ type: "game_event", event: ev });
      }
    }

    this.broadcast({
      type: "state_updated",
      day: this.state.day,
      phase: this.state.phase,
      winner: this.state.winner,
    });

    return true;
  }

  async run(options?: {
    abortSignal?: AbortSignal;
    maxSteps?: number;
  }): Promise<GodView> {
    const maxSteps = options?.maxSteps ?? 500;
    let count = 0;

    while (!this.isFinished && count < maxSteps) {
      if (options?.abortSignal?.aborted) {
        throw new Error("GameRunner aborted");
      }
      const advanced = await this.stepOnce(options?.abortSignal);
      if (!advanced) break;
      count++;
    }

    return this.getGodView();
  }
}
