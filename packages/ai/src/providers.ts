import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV1 } from "ai";

export type AIModel = LanguageModelV1;

export type ProviderKind =
  | "openai"
  | "anthropic"
  | "google"
  | "deepseek"
  | "openrouter"
  | "openai-compatible";

export interface AgentModelConfig {
  provider: ProviderKind;
  modelId: string;
  apiKey?: string;
  baseURL?: string;
  temperature?: number;
  maxTokens?: number;
  /**
   * When provider is "openai", set true to use OpenAI Responses API.
   */
  useResponsesApi?: boolean;
}

export function resolveLanguageModel(config: AgentModelConfig): LanguageModelV1 {
  switch (config.provider) {
    case "openai": {
      const openai = createOpenAI({
        apiKey: config.apiKey ?? process.env.OPENAI_API_KEY,
        baseURL: config.baseURL,
      });
      return config.useResponsesApi
        ? openai.responses(config.modelId)
        : openai(config.modelId);
    }

    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey: config.apiKey ?? process.env.ANTHROPIC_API_KEY,
        baseURL: config.baseURL,
      });
      return anthropic(config.modelId);
    }

    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: config.apiKey ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY,
        baseURL: config.baseURL,
      });
      return google(config.modelId);
    }

    case "deepseek": {
      const deepseek = createOpenAICompatible({
        name: "deepseek",
        apiKey: config.apiKey ?? process.env.DEEPSEEK_API_KEY,
        baseURL: config.baseURL ?? "https://api.deepseek.com/v1",
      });
      return deepseek(config.modelId);
    }

    case "openrouter": {
      const openrouter = createOpenAICompatible({
        name: "openrouter",
        apiKey: config.apiKey ?? process.env.OPENROUTER_API_KEY,
        baseURL: config.baseURL ?? "https://openrouter.ai/api/v1",
      });
      return openrouter(config.modelId);
    }

    case "openai-compatible": {
      if (!config.baseURL) {
        throw new Error(
          'provider "openai-compatible" requires a baseURL in AgentModelConfig',
        );
      }
      const compat = createOpenAICompatible({
        name: "openai-compatible",
        apiKey: config.apiKey ?? process.env.OPENAI_API_KEY ?? "EMPTY",
        baseURL: config.baseURL,
      });
      return compat(config.modelId);
    }
  }
}
