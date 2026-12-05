import {
  generateText,
  streamText,
  type CoreMessage,
  type LanguageModelV1,
} from "ai";
import {
  ActionSchema,
  type Action,
  type PlayerDecision,
  type PlayerView,
  type TokenUsage,
} from "@lupus/protocol";
import {
  buildCurrentTurnPrompt,
  buildHistoryMessages,
  buildSystemPrompt,
} from "./context.ts";
import { resolveLanguageModel, type AgentModelConfig } from "./providers.ts";
import { buildToolSet } from "./tools.ts";

export interface DecideAuditEvent {
  level: "warn" | "error";
  code: string;
  message: string;
  detail?: unknown;
}

export interface DecideOptions {
  model?: LanguageModelV1;
  modelConfig?: AgentModelConfig;
  persona?: string;
  maxRetries?: number;
  validate?: (action: Action) => { ok: true } | { ok: false; error: string };
  fallback?: () => Action;
  onThoughtDelta?: (delta: string) => void;
  onAudit?: (audit: DecideAuditEvent) => void;
  abortSignal?: AbortSignal;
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

  const model =
    options.model ??
    (options.modelConfig ? resolveLanguageModel(options.modelConfig) : undefined);
  if (!model) {
    throw new Error("decideWithAI requires either model or modelConfig");
  }

  const system = buildSystemPrompt(view, options.persona);
  const baseMessages: CoreMessage[] = [
    ...buildHistoryMessages(view),
    { role: "user", content: buildCurrentTurnPrompt(view) },
  ];
  const tools = buildToolSet(pending);
  const maxRetries = options.maxRetries ?? 2;
  const modelLabel = options.modelConfig
    ? `${options.modelConfig.provider}/${options.modelConfig.modelId}`
    : model.modelId;

  const startedAt = Date.now();
  const workingMessages: CoreMessage[] = [...baseMessages];
  let lastError = "模型未返回有效工具调用";
  let lastUsage: TokenUsage | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let text = "";
      let toolCalls: Array<{ toolName: string; args: unknown }> = [];
      let rawUsage: unknown;
      let providerMetadata: unknown;

      const commonParams = {
        model,
        system,
        messages: workingMessages,
        tools,
        toolChoice: { type: "tool", toolName: pending.tool } as const,
        temperature: options.modelConfig?.temperature,
        maxTokens: options.modelConfig?.maxTokens,
        abortSignal: options.abortSignal,
      };

      if (options.onThoughtDelta) {
        const result = streamText(commonParams);
        for await (const part of result.fullStream) {
          // Only stream the concise assistant text output; intentionally ignore
          // raw provider CoT/reasoning tokens (verbose, often English, lossy across gateways).
          if (part.type === "text-delta") {
            text += part.textDelta;
            options.onThoughtDelta(part.textDelta);
          }
        }
        const finalToolCalls = await result.toolCalls;
        toolCalls = finalToolCalls.map((tc) => ({
          toolName: tc.toolName,
          args: tc.args,
        }));
        rawUsage = await result.usage;
        providerMetadata = await result.experimental_providerMetadata;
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

      lastUsage = extractUsage(rawUsage, providerMetadata);
      const thought = text.trim() || undefined;

      const call = toolCalls.find((tc) => tc.toolName === pending.tool) ?? toolCalls[0];
      if (!call) {
        lastError = `未检测到工具调用，请必须调用 "${pending.tool}" 工具。`;
      } else {
        const candidate = {
          tool: call.toolName,
          ...(typeof call.args === "object" && call.args !== null ? call.args : {}),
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
      lastError = err instanceof Error ? err.message : String(err);
      options.onAudit?.({
        level: "warn",
        code: "AI_CALL_ERROR",
        message: `${view.self.seat}号第 ${attempt + 1} 次模型调用异常：${lastError}`,
        detail: { attempt, tool: pending.tool, error: lastError },
      });
    }
  }

  if (options.fallback) {
    const fallbackAction = options.fallback();
    options.onAudit?.({
      level: "error",
      code: "AI_ACTION_FALLBACK",
      message: `${view.self.seat}号重试耗尽（${maxRetries + 1}次），执行安全兜底动作 ${fallbackAction.tool}。最后错误：${lastError}`,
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
    `AI decision failed for seat ${view.self.seat} after ${maxRetries + 1} attempts: ${lastError}`,
  );
}
