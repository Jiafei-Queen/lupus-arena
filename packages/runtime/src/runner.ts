import {
  AIConnectionError,
  type ConnectionRecoveredEvent,
  type ConnectionWarningEvent,
} from "@lupus/ai";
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
import {
  extractSpeechMessages,
  isSpeechAction,
  type Camp,
  type GameEvent,
  type GodView,
  type PendingStep,
  type Phase,
  type PlayerDecision,
  type PlayerView,
  type PublicView,
  type SeatId,
} from "@lupus/protocol";
import type { ControllerContext, PlayerController } from "./controller.ts";
import { MemoryEventStore, type EventStore } from "./store.ts";

function sleepWithAbort(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      abortSignal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    };
    abortSignal?.addEventListener("abort", onAbort, { once: true });
  });
}

function computeSpeechDelayMs(baseMs: number, nextMessage: string): number {
  if (baseMs <= 0) return 0;
  const minMs = Math.round(baseMs * 0.7);
  const maxMs = Math.round(baseMs * 1.5);
  const scaled = Math.round(minMs + nextMessage.length * 25);
  return Math.min(maxMs, Math.max(minMs, scaled));
}

export type RuntimeEvent =
  | { type: "game_event"; event: GameEvent }
  | { type: "thought_delta"; seat: SeatId; delta: string }
  | { type: "awaiting_action"; pending: PendingStep }
  | { type: "state_updated"; day: number; phase: Phase; winner?: Camp }
  | { type: "connection_warning"; warning: ConnectionWarningEvent }
  | { type: "connection_ok"; info: ConnectionRecoveredEvent }
  | { type: "game_stopped"; reason: string; seat?: SeatId; code?: string };

export type RuntimeListener = (event: RuntimeEvent) => void;

export interface GameRunnerOptions {
  game: Omit<CreateGameOptions, "players">;
  controllers: PlayerController[];
  store?: EventStore;
  /**
   * Base interval (ms) between consecutive chatroom bubbles when a single
   * speech decision contains multiple messages. Defaults to 0 (immediate).
   */
  speechIntervalMs?: number;
}

export class GameRunner {
  private state: GodState;
  private readonly controllers = new Map<SeatId, PlayerController>();
  private readonly store: EventStore;
  private readonly speechIntervalMs: number;
  private readonly listeners = new Set<RuntimeListener>();
  private storeInitialized = false;
  private paused = false;
  private pauseResolvers: Array<() => void> = [];
  private stopped = false;
  private stopReasonMessage: string | null = null;
  private auditWriteChain: Promise<void> = Promise.resolve();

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
    this.speechIntervalMs = options.speechIntervalMs ?? 0;
  }

  get gameId(): string {
    return this.state.gameId;
  }

  get isFinished(): boolean {
    return this.state.phase === "GameOver";
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  get stopReason(): string | null {
    return this.stopReasonMessage;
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
    const op = this.auditWriteChain.then(async () => {
      const res = appendAuditEvent(this.state, { seat, ...audit });
      this.state = res.state;
      await this.store.append([res.event]);
      this.broadcast({ type: "game_event", event: res.event });
    });
    this.auditWriteChain = op.catch(() => {});
    await op;
  }

  private async collectDecision(
    seat: SeatId,
    snapshotState: GodState,
    abortSignal?: AbortSignal,
    externalAbortSignal?: AbortSignal,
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
        if (!abortSignal?.aborted) {
          this.broadcast({ type: "thought_delta", seat, delta });
        }
      },
      onAudit: (audit) => {
        pendingAudits.push(audit);
      },
      onConnectionWarning: (warning) => {
        if (!abortSignal?.aborted) {
          this.broadcast({ type: "connection_warning", warning });
        }
      },
      onConnectionRecovered: (info) => {
        if (!abortSignal?.aborted) {
          this.broadcast({ type: "connection_ok", info });
        }
      },
      abortSignal,
    };

    try {
      const decision = await controller.decide(view, ctx);
      return { seat, decision };
    } finally {
      if (!externalAbortSignal?.aborted) {
        for (const audit of pendingAudits) {
          await this.recordAudit(seat, audit);
        }
      }
    }
  }

  /**
   * Executes one FSM step (either a single sequential turn or a concurrent batch).
   * Returns true if a step was executed, false if the game is already over or stopped.
   */
  async stepOnce(abortSignal?: AbortSignal): Promise<boolean> {
    if (this.stopped) {
      return false;
    }

    await this.ensureStoreInitialized();
    await this.waitIfPaused(abortSignal);

    const pending = getPendingStep(this.state);
    if (!pending) {
      return false;
    }

    this.broadcast({ type: "awaiting_action", pending });

    const snapshot = this.state;
    const stepAbort = new AbortController();
    const onExternalAbort = () => stepAbort.abort();
    if (abortSignal?.aborted) {
      stepAbort.abort();
    } else {
      abortSignal?.addEventListener("abort", onExternalAbort, { once: true });
    }

    let firstFatalError: unknown = null;
    let collected: Array<{ seat: SeatId; decision: PlayerDecision }>;
    try {
      if (pending.mode === "concurrent") {
        const results = await Promise.allSettled(
          pending.actions.map(async (a) => {
            try {
              return await this.collectDecision(
                a.seat,
                snapshot,
                stepAbort.signal,
                abortSignal,
              );
            } catch (err) {
              if (firstFatalError === null && !abortSignal?.aborted) {
                firstFatalError = err;
                stepAbort.abort();
              }
              throw err;
            }
          }),
        );

        if (abortSignal?.aborted) {
          throw new Error("Aborted");
        }
        if (firstFatalError !== null) {
          throw firstFatalError;
        }
        collected = results.map((r) => {
          if (r.status === "rejected") throw r.reason;
          return r.value;
        });
      } else {
        try {
          collected = [
            await this.collectDecision(
              pending.actions[0]!.seat,
              snapshot,
              stepAbort.signal,
              abortSignal,
            ),
          ];
        } catch (err) {
          if (!abortSignal?.aborted) {
            firstFatalError = err;
          }
          throw err;
        }
      }
    } catch (err) {
      if (!abortSignal?.aborted) {
        const fatal = firstFatalError ?? err;
        const reason = fatal instanceof Error ? fatal.message : String(fatal);
        this.stopped = true;
        this.stopReasonMessage = reason;
        this.broadcast({
          type: "game_stopped",
          reason,
          seat: fatal instanceof AIConnectionError ? fatal.seat : undefined,
          code: fatal instanceof AIConnectionError ? fatal.code : undefined,
        });
        throw fatal;
      }
      throw err;
    } finally {
      abortSignal?.removeEventListener("abort", onExternalAbort);
    }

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

      if (isSpeechAction(finalAction)) {
        const msgs = extractSpeechMessages(finalAction);
        if (msgs.length > 1) {
          const finalDone = finalAction.done ?? true;
          for (let i = 0; i < msgs.length; i++) {
            if (i > 0) {
              await this.waitIfPaused(abortSignal);
              const delayMs = computeSpeechDelayMs(
                this.speechIntervalMs,
                msgs[i]!,
              );
              await sleepWithAbort(delayMs, abortSignal);
              await this.waitIfPaused(abortSignal);
            }
            const isLast = i === msgs.length - 1;
            const result = step(this.state, {
              seat,
              action: {
                tool: finalAction.tool,
                message: msgs[i]!,
                done: isLast ? finalDone : false,
              },
              thought: i === 0 ? finalThought : undefined,
            });
            this.state = result.state;
            await this.store.append(result.events);
            for (const ev of result.events) {
              this.broadcast({ type: "game_event", event: ev });
            }
          }
          continue;
        }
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

    while (!this.isFinished && !this.isStopped && count < maxSteps) {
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
