import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV1 } from "ai";

export type AIModel = LanguageModelV1;

/**
 * Wire-protocol level provider kinds:
 * - "openai": OpenAI Responses API
 * - "openai-compatible": OpenAI Chat Completions compatible API (OpenAI Chat, DeepSeek, OpenRouter, vLLM, Ollama, gateways, etc.)
 * - "anthropic": Anthropic Messages API
 * - "google": Google Gemini API
 */
export type ProviderKind =
  | "openai-compatible"
  | "openai"
  | "anthropic"
  | "google";

export type ReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | (string & {});

export type ProviderOptionsMap = Record<string, Record<string, unknown>>;

export interface AgentModelConfig {
  provider: ProviderKind;
  modelId: string;
  apiKey?: string;
  baseURL?: string;
  temperature?: number;
  topP?: number;
  topK?: number;
  maxTokens?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  seed?: number;
  stopSequences?: string[];
  /**
   * Reasoning effort level (e.g. "none", "minimal", "low", "medium", "high", "xhigh").
   * Mapped automatically to each provider's native parameter.
   */
  reasoningEffort?: ReasoningEffort;
  /**
   * Additional HTTP headers sent with every LLM request.
   * Supports placeholders: {{CTX_ID}} / ${CTX_ID} / {CTX_ID}, {{GAME_ID}} / ${GAME_ID}, {{SEAT}} / ${SEAT}.
   */
  headers?: Record<string, string>;
  /**
   * Arbitrary extra JSON fields deep-merged into the outgoing HTTP request body.
   * Supports any vendor/gateway-specific parameters (e.g. enable_thinking, min_p,
   * repetition_penalty, prompt_cache_key: "{{CTX_ID}}", store, service_tier, etc.).
   * String values also support CTX_ID / GAME_ID / SEAT placeholder substitution.
   */
  extraBody?: Record<string, unknown>;
  /**
   * Optional raw providerOptions passed through to Vercel AI SDK (merged with reasoningEffort mapping).
   */
  providerOptions?: ProviderOptionsMap;
}

export interface PlaceholderContext {
  ctxId: string;
  gameId: string;
  seat: number;
}

/**
 * Generates a deterministic, game-and-seat-scoped context ID suitable for
 * prompt caching keys, session affinity, or gateway tracing headers/fields.
 */
export function buildContextId(gameId: string, seat: number): string {
  return `${gameId}:seat-${seat}`;
}

export function replacePlaceholders(
  raw: string,
  ctx: PlaceholderContext,
): string {
  return raw
    .replace(/\{\{CTX_ID\}\}|\$\{CTX_ID\}|\{CTX_ID\}/g, ctx.ctxId)
    .replace(/\{\{GAME_ID\}\}|\$\{GAME_ID\}|\{GAME_ID\}/g, ctx.gameId)
    .replace(/\{\{SEAT\}\}|\$\{SEAT\}|\{SEAT\}/g, String(ctx.seat));
}

function resolvePlaceholdersDeep(
  value: unknown,
  ctx?: PlaceholderContext,
): unknown {
  if (!ctx) return value;
  if (typeof value === "string") return replacePlaceholders(value, ctx);
  if (Array.isArray(value)) {
    return value.map((item) => resolvePlaceholdersDeep(item, ctx));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolvePlaceholdersDeep(v, ctx);
    }
    return out;
  }
  return value;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function deepMergeObjects(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const existing = result[key];
    if (isPlainObject(existing) && isPlainObject(value)) {
      result[key] = deepMergeObjects(existing, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Substitutes CTX_ID / GAME_ID / SEAT placeholders in HTTP header values.
 */
export function resolveRequestHeaders(
  headers: Record<string, string> | undefined,
  ctx: PlaceholderContext,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const entries = Object.entries(headers);
  if (entries.length === 0) return undefined;

  const resolved: Record<string, string> = {};
  for (const [key, value] of entries) {
    resolved[key] = replacePlaceholders(value, ctx);
  }
  return resolved;
}

function sanitizeHeadersForLog(
  headers: HeadersInit | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  const entries: Array<[string, string]> =
    headers instanceof Headers
      ? Array.from(headers.entries())
      : Array.isArray(headers)
        ? headers
        : Object.entries(headers);
  for (const [k, v] of entries) {
    const lower = k.toLowerCase();
    if (
      lower === "authorization" ||
      lower === "x-api-key" ||
      lower === "api-key" ||
      lower.includes("secret") ||
      lower.includes("token")
    ) {
      out[k] = v.length > 8 ? `${v.slice(0, 4)}***${v.slice(-4)}` : "***";
    } else {
      out[k] = v;
    }
  }
  return out;
}

function appendDebugLog(logFile: string, record: Record<string, unknown>): void {
  try {
    mkdirSync(dirname(logFile), { recursive: true });
    appendFileSync(
      logFile,
      `${JSON.stringify({ ts: new Date().toISOString(), ...record })}\n`,
      "utf8",
    );
  } catch {
    // Never break LLM calls due to logging IO errors
  }
}

function getDebugLogFile(): string | undefined {
  if (process.env.LUPUS_LOG_FILE) return process.env.LUPUS_LOG_FILE;
  if (process.env.LUPUS_DEBUG === "1" || process.env.LUPUS_DEBUG === "true") {
    return "logs/lupus-ai.jsonl";
  }
  return undefined;
}

/**
 * Creates a fetch wrapper that:
 * 1. Deep-merges `extraBody` into JSON POST request bodies (resolving CTX_ID / GAME_ID / SEAT).
 * 2. Optionally logs sanitized HTTP requests/responses/errors to `LUPUS_LOG_FILE` (or `logs/lupus-ai.jsonl` when `LUPUS_DEBUG=1`).
 */
export function createExtraBodyFetch(
  extraBody: Record<string, unknown> | undefined,
  ctx?: PlaceholderContext,
  baseFetch: typeof fetch = globalThis.fetch,
  logFile: string | undefined = getDebugLogFile(),
): typeof fetch {
  const resolvedPatch =
    extraBody && Object.keys(extraBody).length > 0
      ? (resolvePlaceholdersDeep(extraBody, ctx) as Record<string, unknown>)
      : undefined;

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    let finalInit = init;
    if (resolvedPatch && init && typeof init.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as unknown;
        if (isPlainObject(parsed)) {
          const merged = deepMergeObjects(parsed, resolvedPatch);
          finalInit = {
            ...init,
            body: JSON.stringify(merged),
          };
        }
      } catch {
        // Non-JSON body; pass through unchanged
      }
    }

    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const startedAt = Date.now();

    if (logFile) {
      appendDebugLog(logFile, {
        event: "http_request",
        ctxId: ctx?.ctxId,
        method: finalInit?.method ?? "GET",
        url,
        headers: sanitizeHeadersForLog(finalInit?.headers),
        bodyPreview:
          typeof finalInit?.body === "string"
            ? finalInit.body.slice(0, 2000)
            : undefined,
      });
    }

    try {
      const response = await baseFetch(input, finalInit);
      if (logFile) {
        let errorBody: string | undefined;
        if (!response.ok) {
          try {
            errorBody = (await response.clone().text()).slice(0, 2000);
          } catch {
            // ignore clone errors
          }
        }
        appendDebugLog(logFile, {
          event: "http_response",
          ctxId: ctx?.ctxId,
          url,
          status: response.status,
          ok: response.ok,
          latencyMs: Date.now() - startedAt,
          errorBody,
        });
      }
      return response;
    } catch (err) {
      if (logFile) {
        appendDebugLog(logFile, {
          event: "http_error",
          ctxId: ctx?.ctxId,
          url,
          latencyMs: Date.now() - startedAt,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      throw err;
    }
  }) as typeof fetch;
}

const EFFORT_TO_THINKING_BUDGET: Record<string, number> = {
  none: 0,
  minimal: 512,
  low: 1024,
  medium: 4096,
  high: 8192,
  xhigh: 16384,
};

/**
 * Builds Vercel AI SDK `providerOptions` from `AgentModelConfig.reasoningEffort`
 * and merges any explicit `AgentModelConfig.providerOptions`.
 */
export function buildProviderOptions(
  config: AgentModelConfig | undefined,
): ProviderOptionsMap | undefined {
  if (!config) return undefined;

  const merged: ProviderOptionsMap = {};
  const effort = config.reasoningEffort;

  if (effort !== undefined) {
    switch (config.provider) {
      case "openai":
        merged.openai = { reasoningEffort: effort };
        break;
      case "openai-compatible":
        merged["openai-compatible"] = { reasoningEffort: effort };
        break;
      case "google": {
        const budget = EFFORT_TO_THINKING_BUDGET[effort];
        if (budget !== undefined) {
          merged.google = { thinkingConfig: { thinkingBudget: budget } };
        }
        break;
      }
      case "anthropic": {
        const budget = EFFORT_TO_THINKING_BUDGET[effort];
        if (budget !== undefined && budget > 0) {
          merged.anthropic = {
            thinking: { type: "enabled", budgetTokens: budget },
          };
        }
        break;
      }
    }
  }

  if (config.providerOptions) {
    for (const [providerKey, opts] of Object.entries(config.providerOptions)) {
      merged[providerKey] = {
        ...(merged[providerKey] ?? {}),
        ...opts,
      };
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function resolveLanguageModel(
  config: AgentModelConfig,
  placeholderCtx?: PlaceholderContext,
): LanguageModelV1 {
  const hasExtraBody =
    config.extraBody !== undefined && Object.keys(config.extraBody).length > 0;
  const logFile = getDebugLogFile();
  const customFetch =
    hasExtraBody || logFile
      ? createExtraBodyFetch(config.extraBody, placeholderCtx, globalThis.fetch, logFile)
      : undefined;

  switch (config.provider) {
    case "openai": {
      const openai = createOpenAI({
        apiKey: config.apiKey ?? process.env.OPENAI_API_KEY,
        baseURL: config.baseURL,
        fetch: customFetch,
      });
      return openai.responses(config.modelId);
    }

    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey: config.apiKey ?? process.env.ANTHROPIC_API_KEY,
        baseURL: config.baseURL,
        fetch: customFetch,
      });
      return anthropic(config.modelId);
    }

    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: config.apiKey ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY,
        baseURL: config.baseURL,
        fetch: customFetch,
      });
      return google(config.modelId);
    }

    case "openai-compatible": {
      const compat = createOpenAICompatible({
        name: "openai-compatible",
        apiKey: config.apiKey ?? process.env.OPENAI_API_KEY ?? "EMPTY",
        baseURL: config.baseURL ?? "https://api.openai.com/v1",
        fetch: customFetch,
      });
      return compat(config.modelId);
    }
  }
}
