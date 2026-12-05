import {
  decideWithAI,
  type AgentModelConfig,
  type AIModel,
  type ConnectionRecoveredEvent,
  type ConnectionWarningEvent,
  type DecideAuditEvent,
} from "@lupus/ai";
import type {
  Action,
  PlayerDecision,
  PlayerKind,
  PlayerView,
  SeatId,
} from "@lupus/protocol";

export interface ControllerContext {
  validate: (action: Action) => { ok: true } | { ok: false; error: string };
  fallback: () => Action;
  onThoughtDelta?: (delta: string) => void;
  onAudit?: (audit: DecideAuditEvent) => void;
  onConnectionWarning?: (warning: ConnectionWarningEvent) => void;
  onConnectionRecovered?: (info: ConnectionRecoveredEvent) => void;
  abortSignal?: AbortSignal;
}

export interface PlayerController {
  readonly seat: SeatId;
  readonly kind: PlayerKind;
  readonly label: string;
  decide(view: PlayerView, ctx: ControllerContext): Promise<PlayerDecision>;
}

export interface AIControllerOptions {
  seat: SeatId;
  label?: string;
  model?: AIModel;
  modelConfig?: AgentModelConfig;
  persona?: string;
  maxRetries?: number;
  retryDelayMs?: number;
  fallbackOnCallError?: boolean;
}

export type AIControllerConfigPatch = Partial<
  Pick<
    AIControllerOptions,
    | "model"
    | "modelConfig"
    | "persona"
    | "maxRetries"
    | "retryDelayMs"
    | "fallbackOnCallError"
  >
>;

export class AIPlayerController implements PlayerController {
  readonly seat: SeatId;
  readonly kind = "ai" as const;
  readonly label: string;
  private options: AIControllerOptions;

  constructor(options: AIControllerOptions) {
    this.seat = options.seat;
    this.label =
      options.label ??
      (options.modelConfig
        ? `${options.modelConfig.provider}/${options.modelConfig.modelId}`
        : options.model?.modelId ?? `AI-${options.seat}`);
    this.options = { ...options };
  }

  /**
   * Hot-updates model / persona / retry configuration for subsequent turns
   * (and in-flight retry attempts) without restarting the game.
   */
  updateConfig(patch: AIControllerConfigPatch): void {
    this.options = {
      ...this.options,
      ...patch,
    };
  }

  getConfig(): Readonly<AIControllerOptions> {
    return this.options;
  }

  async decide(
    view: PlayerView,
    ctx: ControllerContext,
  ): Promise<PlayerDecision> {
    return decideWithAI(view, {
      model: this.options.model,
      modelConfig: this.options.modelConfig,
      getModelConfig: () => this.options.modelConfig,
      persona: this.options.persona,
      maxRetries: this.options.maxRetries,
      retryDelayMs: this.options.retryDelayMs,
      fallbackOnCallError: this.options.fallbackOnCallError,
      validate: ctx.validate,
      fallback: ctx.fallback,
      onThoughtDelta: ctx.onThoughtDelta,
      onAudit: ctx.onAudit,
      onConnectionWarning: ctx.onConnectionWarning,
      onConnectionRecovered: ctx.onConnectionRecovered,
      abortSignal: ctx.abortSignal,
    });
  }
}

export interface HumanPromptRequest {
  seat: SeatId;
  view: PlayerView;
  submit: (decision: PlayerDecision) => { ok: true } | { ok: false; error: string };
  cancel: (reason?: string) => void;
}

export class HumanPlayerController implements PlayerController {
  readonly seat: SeatId;
  readonly kind = "human" as const;
  readonly label: string;
  private readonly onPrompt: (request: HumanPromptRequest) => void;
  private pendingResolve: ((decision: PlayerDecision) => void) | null = null;
  private pendingReject: ((err: Error) => void) | null = null;
  private pendingValidate: ControllerContext["validate"] | null = null;

  constructor(options: {
    seat: SeatId;
    label?: string;
    onPrompt: (request: HumanPromptRequest) => void;
  }) {
    this.seat = options.seat;
    this.label = options.label ?? `Human-${options.seat}`;
    this.onPrompt = options.onPrompt;
  }

  submit(decision: PlayerDecision): { ok: true } | { ok: false; error: string } {
    if (!this.pendingResolve || !this.pendingValidate) {
      return { ok: false, error: "当前未等待该玩家输入。" };
    }
    const validation = this.pendingValidate(decision.action);
    if (!validation.ok) {
      return validation;
    }
    const resolve = this.pendingResolve;
    this.clearPending();
    resolve(decision);
    return { ok: true };
  }

  cancel(reason = "Human input cancelled"): void {
    if (!this.pendingReject) return;
    const reject = this.pendingReject;
    this.clearPending();
    reject(new Error(reason));
  }

  private clearPending(): void {
    this.pendingResolve = null;
    this.pendingReject = null;
    this.pendingValidate = null;
  }

  async decide(
    view: PlayerView,
    ctx: ControllerContext,
  ): Promise<PlayerDecision> {
    if (ctx.abortSignal?.aborted) {
      throw new Error("Aborted");
    }

    return new Promise<PlayerDecision>((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
      this.pendingValidate = ctx.validate;

      const onAbort = () => {
        this.cancel("Aborted");
      };
      ctx.abortSignal?.addEventListener("abort", onAbort, { once: true });

      this.onPrompt({
        seat: this.seat,
        view,
        submit: (decision) => {
          const result = this.submit(decision);
          if (result.ok) {
            ctx.abortSignal?.removeEventListener("abort", onAbort);
          }
          return result;
        },
        cancel: (reason) => {
          ctx.abortSignal?.removeEventListener("abort", onAbort);
          this.cancel(reason);
        },
      });
    });
  }
}

export class ScriptedPlayerController implements PlayerController {
  readonly seat: SeatId;
  readonly kind = "ai" as const;
  readonly label: string;
  private readonly handler: (
    view: PlayerView,
    ctx: ControllerContext,
  ) => PlayerDecision | Promise<PlayerDecision>;

  constructor(options: {
    seat: SeatId;
    label?: string;
    handler?: (
      view: PlayerView,
      ctx: ControllerContext,
    ) => PlayerDecision | Promise<PlayerDecision>;
  }) {
    this.seat = options.seat;
    this.label = options.label ?? `Scripted-${options.seat}`;
    this.handler =
      options.handler ??
      ((view, ctx) => ({
        thought: `作为${view.self.seat}号(${view.self.role})执行默认动作`,
        action: ctx.fallback(),
      }));
  }

  async decide(
    view: PlayerView,
    ctx: ControllerContext,
  ): Promise<PlayerDecision> {
    return this.handler(view, ctx);
  }
}
