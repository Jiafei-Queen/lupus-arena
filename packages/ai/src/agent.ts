import {
  generateText,
  InvalidToolArgumentsError,
  NoSuchToolError,
  streamText,
  ToolCallRepairError,
  type CoreMessage,
  type LanguageModelV1,
} from "ai";
import {
  ActionSchema,
  type Action,
  type PlayerDecision,
  type PlayerView,
  type SeatId,
  type TokenUsage,
} from "@lupus/protocol";
import {
  buildCurrentTurnPrompt,
  buildHistoryMessages,
  buildSystemPrompt,
} from "./context.ts";
import {
  buildContextId,
  buildProviderOptions,
  resolveLanguageModel,
  resolveRequestHeaders,
  type AgentModelConfig,
} from "./providers.ts";
import { buildToolSet } from "./tools.ts";

export interface DecideAuditEvent {
  level: "warn" | "error";
  code: string;
  message: string;
  detail?: unknown;
}

export interface ConnectionWarningEvent {
  seat: SeatId;
  model: string;
  attempt: number;
  maxAttempts: number;
  maxRetries: number;
  willRetry: boolean;
  error: string;
  timestamp: string;
}

export interface ConnectionRecoveredEvent {
  seat: SeatId;
  model: string;
  attempt: number;
  timestamp: string;
}

export class AIConnectionError extends Error {
  readonly code = "AI_CONNECTION_EXHAUSTED" as const;
  readonly seat: SeatId;
  readonly model: string;
  readonly attempts: number;
  readonly maxRetries: number;
  readonly lastError: string;

  constructor(params: {
    seat: SeatId;
    model: string;
    attempts: number;
    maxRetries: number;
    lastError: string;
    message?: string;
    cause?: unknown;
  }) {
    super(
      params.message ??
        `${params.seat}号连接连续失败，已超出最大重试次数（共尝试 ${params.attempts} 次），自动停止对局。最后错误：${params.lastError}`,
      { cause: params.cause },
    );
    this.name = "AIConnectionError";
    this.seat = params.seat;
    this.model = params.model;
    this.attempts = params.attempts;
    this.maxRetries = params.maxRetries;
    this.lastError = params.lastError;
  }
}

export interface DecideOptions {
  model?: LanguageModelV1;
  modelConfig?: AgentModelConfig;
  /**
   * Optional dynamic resolver called before each attempt so hot-reloaded model
   * configuration (e.g. fixed apiKey/baseURL/params) takes effect on retries too.
   */
  getModelConfig?: () => AgentModelConfig | undefined;
  persona?: string;
  maxRetries?: number;
  /**
   * Base delay (ms) before retrying after a connection/API call error.
   * Defaults to 1000ms when `modelConfig` is used, or 0ms for injected mock models.
   */
  retryDelayMs?: number;
  /**
   * If true, falls back to `fallback()` when connection/API call retries are exhausted
   * instead of throwing `AIConnectionError`. Defaults to false (stops the game).
   */
  fallbackOnCallError?: boolean;
  validate?: (action: Action) => { ok: true } | { ok: false; error: string };
  fallback?: () => Action;
  onThoughtDelta?: (delta: string) => void;
  onAudit?: (audit: DecideAuditEvent) => void;
  onConnectionWarning?: (warning: ConnectionWarningEvent) => void;
  onConnectionRecovered?: (info: ConnectionRecoveredEvent) => void;
  abortSignal?: AbortSignal;
}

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

function extractUsage(rawUsage: unknown, providerMetadata?: unknown): TokenUsage | undefined {
  if (!rawUsage || typeof rawUsage !== "object") return undefined;
  const u = rawUsage as {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  if (
    typeof u.promptTokens !== "number" ||
    typeof u.completionTokens !== "number"
  ) {
    return undefined;
  }

  let cachedInputTokens: number | undefined;
  if (providerMetadata && typeof providerMetadata === "object") {
    const pm = providerMetadata as Record<string, Record<string, unknown>>;
    const openaiCached = pm.openai?.cachedPromptTokens;
    const anthropicCached = pm.anthropic?.cacheReadInputTokens;
    if (typeof openaiCached === "number") cachedInputTokens = openaiCached;
    else if (typeof anthropicCached === "number")
      cachedInputTokens = anthropicCached;
  }

  return {
    promptTokens: u.promptTokens,
    completionTokens: u.completionTokens,
    totalTokens: u.totalTokens ?? u.promptTokens + u.completionTokens,
    cachedInputTokens,
  };
}

function isModelToolOutputError(err: unknown): boolean {
  return (
    InvalidToolArgumentsError.isInstance(err) ||
    NoSuchToolError.isInstance(err) ||
    ToolCallRepairError.isInstance(err)
  );
}

function formatErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const e = err as Error & {
    code?: string;
    statusCode?: number;
    url?: string;
    responseBody?: string;
    cause?: unknown;
  };
  const parts: string[] = [e.message];
  if (typeof e.code === "string" && e.code && !e.message.includes(e.code)) {
    parts.push(`code=${e.code}`);
  }
  if (typeof e.statusCode === "number") {
    parts.push(`HTTP ${e.statusCode}`);
  }
  if (typeof e.url === "string") {
    parts.push(`url=${e.url}`);
  }
  if (typeof e.responseBody === "string" && e.responseBody.trim()) {
    parts.push(`body=${e.responseBody.trim().slice(0, 300)}`);
  }
  if (e.cause instanceof Error && e.cause.message !== e.message) {
    const causeCode = (e.cause as Error & { code?: string }).code;
    parts.push(
      causeCode && !e.cause.message.includes(causeCode)
        ? `cause=${causeCode}: ${e.cause.message}`
        : `cause=${e.cause.message}`,
    );
  }
  return parts.join(" | ");
}

export async function decideWithAI(
  view: PlayerView,
  options: DecideOptions,
): Promise<PlayerDecision> {
  const pending = view.pendingAction;
  if (!pending) {
    throw new Error(
      `decideWithAI called for seat ${view.self.seat} without pendingAction`,
    );
  }

  const ctxId = buildContextId(view.gameId, view.self.seat);
  const placeholderCtx = {
    ctxId,
    gameId: view.gameId,
    seat: view.self.seat,
  };

  let activeModelConfig = options.getModelConfig?.() ?? options.modelConfig;
  let model =
    options.model ??
    (activeModelConfig
      ? resolveLanguageModel(activeModelConfig, placeholderCtx)
      : undefined);
  if (!model) {
    throw new Error("decideWithAI requires either model or modelConfig");
  }

  const system = buildSystemPrompt(view, options.persona);
  const baseMessages: CoreMessage[] = [
    ...buildHistoryMessages(view),
    { role: "user", content: buildCurrentTurnPrompt(view) },
  ];
  const tools = buildToolSet(pending);
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const maxAttempts = maxRetries + 1;
  const retryDelayMs =
    options.retryDelayMs ?? (options.model ? 0 : 1000);
  let modelLabel = activeModelConfig
    ? `${activeModelConfig.provider}/${activeModelConfig.modelId}`
    : model.modelId;

  const startedAt = Date.now();
  const workingMessages: CoreMessage[] = [...baseMessages];
  let lastError = "模型未返回有效工具调用";
  let lastFailureKind: "call_error" | "validation_error" | null = null;
  let lastCallErr: unknown = undefined;
  let lastUsage: TokenUsage | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.abortSignal?.aborted) {
      throw new Error("Aborted");
    }

    if (!options.model && options.getModelConfig) {
      const latestConfig = options.getModelConfig();
      if (latestConfig && latestConfig !== activeModelConfig) {
        activeModelConfig = latestConfig;
        model = resolveLanguageModel(activeModelConfig, placeholderCtx);
        modelLabel = `${activeModelConfig.provider}/${activeModelConfig.modelId}`;
      }
    }

    try {
      let text = "";
      let toolCalls: Array<{ toolName: string; args: unknown }> = [];
      let rawUsage: unknown;
      let providerMetadata: unknown;

      const headers = resolveRequestHeaders(
        activeModelConfig?.headers,
        placeholderCtx,
      );
      const providerOptions = buildProviderOptions(activeModelConfig);

      const commonParams = {
        model,
        system,
        messages: workingMessages,
        tools,
        toolChoice: { type: "tool", toolName: pending.tool } as const,
        // Retry is managed explicitly by decideWithAI so every failure is audited immediately.
        maxRetries: 0,
        temperature: activeModelConfig?.temperature,
        topP: activeModelConfig?.topP,
        topK: activeModelConfig?.topK,
        maxTokens: activeModelConfig?.maxTokens,
        presencePenalty: activeModelConfig?.presencePenalty,
        frequencyPenalty: activeModelConfig?.frequencyPenalty,
        seed: activeModelConfig?.seed,
        stopSequences: activeModelConfig?.stopSequences,
        headers,
        providerOptions: providerOptions as Record<string, Record<string, never>> | undefined,
        abortSignal: options.abortSignal,
      };

      if (options.onThoughtDelta) {
        const result = streamText(commonParams);
        let streamError: unknown = null;
        for await (const part of result.fullStream) {
          // Only stream the concise assistant text output; intentionally ignore
          // raw provider CoT/reasoning tokens (verbose, often English, lossy across gateways).
          if (part.type === "text-delta") {
            text += part.textDelta;
            options.onThoughtDelta(part.textDelta);
          } else if (part.type === "tool-call") {
            toolCalls.push({
              toolName: part.toolName,
              args: part.args,
            });
          } else if (part.type === "finish") {
            rawUsage = part.usage;
            providerMetadata = part.experimental_providerMetadata;
          } else if (part.type === "error") {
            streamError = part.error;
            break;
          }
        }
        if (streamError !== null) {
          throw streamError;
        }
      } else {
        const result = await generateText(commonParams);
        text = result.text;
        toolCalls = result.toolCalls.map((tc) => ({
          toolName: tc.toolName,
          args: tc.args,
        }));
        rawUsage = result.usage;
        providerMetadata = result.experimental_providerMetadata;
      }

      // Connection / API request succeeded — clear any active connection warnings for this seat.
      options.onConnectionRecovered?.({
        seat: view.self.seat,
        model: modelLabel,
        attempt: attempt + 1,
        timestamp: new Date().toISOString(),
      });

      lastUsage = extractUsage(rawUsage, providerMetadata);

      const call = toolCalls.find((tc) => tc.toolName === pending.tool) ?? toolCalls[0];
      let thought = text.trim() || undefined;

      if (!call) {
        lastError = `未检测到工具调用，请必须调用 "${pending.tool}" 工具。`;
      } else {
        const rawArgs =
          typeof call.args === "object" && call.args !== null
            ? { ...(call.args as Record<string, unknown>) }
            : {};
        if (typeof rawArgs.thought === "string" && rawArgs.thought.trim().length > 0) {
          thought = rawArgs.thought.trim();
        }
        delete rawArgs.thought;

        // Clean up speech messages array (trim and drop blank lines; cap to reasonable length)
        if (Array.isArray(rawArgs.messages)) {
          const cleaned = rawArgs.messages
            .filter((m): m is string => typeof m === "string")
            .map((m) => m.trim())
            .filter((m) => m.length > 0);
          rawArgs.messages = cleaned;
        }

        const candidate = {
          tool: call.toolName,
          ...rawArgs,
        };
        const parsed = ActionSchema.safeParse(candidate);
        if (!parsed.success) {
          lastError = `工具参数 Schema 校验失败: ${parsed.error.issues.map((i) => i.message).join("; ")}`;
        } else {
          const action = parsed.data;
          const validation = options.validate ? options.validate(action) : { ok: true as const };
          if (validation.ok) {
            return {
              thought,
              action,
              meta: {
                model: modelLabel,
                usage: lastUsage,
                latencyMs: Date.now() - startedAt,
                retries: attempt,
                fallback: false,
              },
            };
          }
          lastError = validation.error;
        }
      }

      lastFailureKind = "validation_error";
      options.onAudit?.({
        level: "warn",
        code: "AI_ACTION_RETRY",
        message: `${view.self.seat}号第 ${attempt + 1} 次决策校验失败：${lastError}`,
        detail: { attempt, tool: pending.tool, error: lastError },
      });

      workingMessages.push({
        role: "assistant",
        content: thought || `（尝试调用 ${pending.tool} 失败）`,
      });
      workingMessages.push({
        role: "user",
        content: `[系统校验失败] ${lastError} 请修正参数并重新调用 \`${pending.tool}\` 工具。`,
      });
    } catch (err) {
      if (options.abortSignal?.aborted) {
        throw err;
      }

      if (isModelToolOutputError(err)) {
        // The API connection succeeded; the model only emitted invalid tool name/arguments.
        options.onConnectionRecovered?.({
          seat: view.self.seat,
          model: modelLabel,
          attempt: attempt + 1,
          timestamp: new Date().toISOString(),
        });
        lastFailureKind = "validation_error";
        lastError = formatErrorMessage(err);
        options.onAudit?.({
          level: "warn",
          code: "AI_ACTION_RETRY",
          message: `${view.self.seat}号第 ${attempt + 1} 次决策校验失败：${lastError}`,
          detail: { attempt, tool: pending.tool, error: lastError },
        });
        workingMessages.push({
          role: "assistant",
          content: `（尝试调用 ${pending.tool} 参数格式有误）`,
        });
        workingMessages.push({
          role: "user",
          content: `[系统校验失败] ${lastError} 请严格按参数要求重新调用 \`${pending.tool}\` 工具。`,
        });
        continue;
      }

      lastFailureKind = "call_error";
      lastCallErr = err;
      lastError = formatErrorMessage(err);
      const willRetry = attempt < maxRetries;
      const timestamp = new Date().toISOString();

      options.onConnectionWarning?.({
        seat: view.self.seat,
        model: modelLabel,
        attempt: attempt + 1,
        maxAttempts,
        maxRetries,
        willRetry,
        error: lastError,
        timestamp,
      });

      options.onAudit?.({
        level: "warn",
        code: "AI_CALL_ERROR",
        message: `${view.self.seat}号第 ${attempt + 1}/${maxAttempts} 次模型调用异常：${lastError}`,
        detail: {
          attempt: attempt + 1,
          maxAttempts,
          maxRetries,
          willRetry,
          tool: pending.tool,
          model: modelLabel,
          error: lastError,
        },
      });

      if (willRetry && retryDelayMs > 0) {
        await sleepWithAbort(retryDelayMs * (attempt + 1), options.abortSignal);
      }
    }
  }

  if (lastFailureKind === "call_error" && !options.fallbackOnCallError) {
    const connErr = new AIConnectionError({
      seat: view.self.seat,
      model: modelLabel,
      attempts: maxAttempts,
      maxRetries,
      lastError,
      cause: lastCallErr,
    });
    options.onAudit?.({
      level: "error",
      code: "AI_CONNECTION_EXHAUSTED",
      message: connErr.message,
      detail: {
        model: modelLabel,
        attempts: maxAttempts,
        maxRetries,
        lastError,
      },
    });
    throw connErr;
  }

  if (options.fallback) {
    const fallbackAction = options.fallback();
    options.onAudit?.({
      level: "error",
      code: "AI_ACTION_FALLBACK",
      message: `${view.self.seat}号重试耗尽（${maxAttempts}次），执行安全兜底动作 ${fallbackAction.tool}。最后错误：${lastError}`,
      detail: { fallbackAction, lastError },
    });

    return {
      thought: `[系统兜底] 重试失败（${lastError}），已执行安全默认动作。`,
      action: fallbackAction,
      meta: {
        model: modelLabel,
        usage: lastUsage,
        latencyMs: Date.now() - startedAt,
        retries: maxRetries,
        fallback: true,
      },
    };
  }

  throw new Error(
    `AI decision failed for seat ${view.self.seat} after ${maxAttempts} attempts: ${lastError}`,
  );
}
