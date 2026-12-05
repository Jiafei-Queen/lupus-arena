import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { PresetId, SeatId } from "@lupus/protocol";
import type {
  AgentModelConfig,
  ProviderKind,
  ProviderOptionsMap,
  ReasoningEffort,
} from "@lupus/runtime";

export interface SeatModelSpec {
  label: string;
  modelConfig: AgentModelConfig;
  persona?: string;
}

export interface LineupProfile {
  id: string;
  name: string;
  description: string;
  mode: "demo" | "ai";
  /**
   * Models cycled across AI seats when mode === "ai".
   */
  models?: SeatModelSpec[];
}

export interface GameLaunchConfig {
  presetId: PresetId;
  mode: "spectator" | "human";
  humanSeat: SeatId;
  humanName: string;
  profileId: string;
  saveReplay: boolean;
  seed?: number;
}

interface RequestParamsConfig {
  temperature?: number;
  temp?: number;
  topP?: number;
  top_p?: number;
  topK?: number;
  top_k?: number;
  maxTokens?: number;
  max_tokens?: number;
  presencePenalty?: number;
  presence_penalty?: number;
  frequencyPenalty?: number;
  frequency_penalty?: number;
  seed?: number;
  stopSequences?: string[];
  stop?: string[];
  reasoningEffort?: ReasoningEffort;
  reasoning_effort?: ReasoningEffort;
  headers?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  extra_body?: Record<string, unknown>;
  body?: Record<string, unknown>;
  providerOptions?: ProviderOptionsMap;
}

interface CustomModelEntry extends RequestParamsConfig {
  label?: string;
  provider: ProviderKind;
  modelId: string;
  apiKey?: string;
  baseURL?: string;
  persona?: string;
}

interface CustomConfigFile {
  theme?: string;
  defaults?: RequestParamsConfig;
  profiles?: Array<
    RequestParamsConfig & {
      id: string;
      name: string;
      description?: string;
      models: CustomModelEntry[];
    }
  >;
}

function parseOptionalNumber(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function parseEnvJsonObject(
  raw: string | undefined,
): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed JSON env var
  }
  return undefined;
}

function parseEnvHeaders(): Record<string, string> | undefined {
  const obj = parseEnvJsonObject(process.env.LUPUS_HEADERS);
  if (!obj) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function getEnvRequestDefaults(): Partial<AgentModelConfig> {
  return {
    temperature: parseOptionalNumber(
      process.env.LUPUS_TEMPERATURE ?? process.env.LUPUS_TEMP,
    ),
    topP: parseOptionalNumber(process.env.LUPUS_TOP_P),
    topK: parseOptionalNumber(process.env.LUPUS_TOP_K),
    maxTokens: parseOptionalNumber(process.env.LUPUS_MAX_TOKENS),
    presencePenalty: parseOptionalNumber(process.env.LUPUS_PRESENCE_PENALTY),
    frequencyPenalty: parseOptionalNumber(process.env.LUPUS_FREQUENCY_PENALTY),
    seed: parseOptionalNumber(process.env.LUPUS_SEED),
    reasoningEffort: (process.env.LUPUS_REASONING_EFFORT || undefined) as
      | ReasoningEffort
      | undefined,
    headers: parseEnvHeaders(),
    extraBody: parseEnvJsonObject(process.env.LUPUS_EXTRA_BODY),
  };
}

function mergeRequestParams(
  ...layers: Array<RequestParamsConfig | Partial<AgentModelConfig> | undefined>
): Partial<AgentModelConfig> {
  const result: Partial<AgentModelConfig> = {};
  let mergedHeaders: Record<string, string> = {};
  let mergedExtraBody: Record<string, unknown> = {};
  let mergedProviderOptions: ProviderOptionsMap = {};

  for (const layer of layers) {
    if (!layer) continue;
    const l = layer as RequestParamsConfig;
    const temp = l.temperature ?? l.temp;
    const topP = l.topP ?? l.top_p;
    const topK = l.topK ?? l.top_k;
    const maxTokens = l.maxTokens ?? l.max_tokens;
    const presencePenalty = l.presencePenalty ?? l.presence_penalty;
    const frequencyPenalty = l.frequencyPenalty ?? l.frequency_penalty;
    const stopSequences = l.stopSequences ?? l.stop;
    const reasoningEffort = l.reasoningEffort ?? l.reasoning_effort;
    const extraBody = l.extraBody ?? l.extra_body ?? l.body;

    if (temp !== undefined) result.temperature = temp;
    if (topP !== undefined) result.topP = topP;
    if (topK !== undefined) result.topK = topK;
    if (maxTokens !== undefined) result.maxTokens = maxTokens;
    if (presencePenalty !== undefined) result.presencePenalty = presencePenalty;
    if (frequencyPenalty !== undefined) result.frequencyPenalty = frequencyPenalty;
    if (l.seed !== undefined) result.seed = l.seed;
    if (stopSequences !== undefined) result.stopSequences = stopSequences;
    if (reasoningEffort !== undefined) result.reasoningEffort = reasoningEffort;
    if (l.headers) {
      mergedHeaders = { ...mergedHeaders, ...l.headers };
    }
    if (extraBody) {
      mergedExtraBody = { ...mergedExtraBody, ...extraBody };
    }
    if (l.providerOptions) {
      for (const [k, v] of Object.entries(l.providerOptions)) {
        mergedProviderOptions[k] = {
          ...(mergedProviderOptions[k] ?? {}),
          ...v,
        };
      }
    }
  }

  if (Object.keys(mergedHeaders).length > 0) result.headers = mergedHeaders;
  if (Object.keys(mergedExtraBody).length > 0) result.extraBody = mergedExtraBody;
  if (Object.keys(mergedProviderOptions).length > 0) {
    result.providerOptions = mergedProviderOptions;
  }

  return result;
}

const DEFAULT_ENV_MODELS: Array<{
  envKey: string;
  id: string;
  name: string;
  buildSpec: () => SeatModelSpec;
}> = [
  {
    envKey: "OPENAI_API_KEY",
    id: "openai",
    name: "OpenAI Responses (gpt-4.1-mini)",
    buildSpec: () => ({
      label: process.env.LUPUS_OPENAI_MODEL ?? "gpt-4.1-mini",
      modelConfig: {
        provider: "openai",
        modelId: process.env.LUPUS_OPENAI_MODEL ?? "gpt-4.1-mini",
      },
    }),
  },
  {
    envKey: "ANTHROPIC_API_KEY",
    id: "anthropic",
    name: "Anthropic (claude-sonnet-4)",
    buildSpec: () => ({
      label: process.env.LUPUS_ANTHROPIC_MODEL ?? "claude-sonnet-4",
      modelConfig: {
        provider: "anthropic",
        modelId:
          process.env.LUPUS_ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514",
      },
    }),
  },
  {
    envKey: "GOOGLE_GENERATIVE_AI_API_KEY",
    id: "google",
    name: "Google (gemini-2.5-flash)",
    buildSpec: () => ({
      label: process.env.LUPUS_GOOGLE_MODEL ?? "gemini-2.5-flash",
      modelConfig: {
        provider: "google",
        modelId: process.env.LUPUS_GOOGLE_MODEL ?? "gemini-2.5-flash",
      },
    }),
  },
  {
    envKey: "DEEPSEEK_API_KEY",
    id: "deepseek",
    name: "DeepSeek (openai-compatible)",
    buildSpec: () => ({
      label: process.env.LUPUS_DEEPSEEK_MODEL ?? "deepseek-chat",
      modelConfig: {
        provider: "openai-compatible",
        modelId: process.env.LUPUS_DEEPSEEK_MODEL ?? "deepseek-chat",
        baseURL: "https://api.deepseek.com/v1",
        apiKey: process.env.DEEPSEEK_API_KEY,
      },
    }),
  },
  {
    envKey: "OPENROUTER_API_KEY",
    id: "openrouter",
    name: "OpenRouter (openai-compatible)",
    buildSpec: () => ({
      label: process.env.LUPUS_OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
      modelConfig: {
        provider: "openai-compatible",
        modelId: process.env.LUPUS_OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: process.env.OPENROUTER_API_KEY,
      },
    }),
  },
];

function loadCustomConfigProfiles(): LineupProfile[] {
  const candidates = [
    resolve(process.cwd(), "lupus.config.json"),
    process.env.HOME
      ? join(process.env.HOME, ".config", "lupus", "config.json")
      : "",
  ].filter(Boolean);

  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const raw = JSON.parse(readFileSync(filePath, "utf8")) as CustomConfigFile;
      if (!Array.isArray(raw.profiles)) continue;
      const envDefaults = getEnvRequestDefaults();

      return raw.profiles
        .filter((p) => p.id && p.name && Array.isArray(p.models) && p.models.length > 0)
        .map((p) => ({
          id: `custom:${p.id}`,
          name: `${p.name} (配置)`,
          description: p.description ?? `来自 ${filePath}`,
          mode: "ai" as const,
          models: p.models.map((m) => ({
            label: m.label ?? m.modelId,
            persona: m.persona,
            modelConfig: {
              ...mergeRequestParams(envDefaults, raw.defaults, p, m),
              provider: m.provider,
              modelId: m.modelId,
              apiKey: m.apiKey,
              baseURL: m.baseURL,
            },
          })),
        }));
    } catch {
      // Ignore malformed optional config file
    }
  }
  return [];
}

export function discoverLineupProfiles(): LineupProfile[] {
  const profiles: LineupProfile[] = [
    {
      id: "demo",
      name: "Demo 演示机器人 (免 API Key)",
      description: "内置规则脚本机器人，带流式中文思路与发言，适合直接体验与调试",
      mode: "demo",
    },
  ];

  // Custom config profiles first (after demo)
  profiles.push(...loadCustomConfigProfiles());

  const envDefaults = getEnvRequestDefaults();

  // Custom OpenAI-compatible env
  if (process.env.LUPUS_BASE_URL && process.env.LUPUS_MODEL) {
    profiles.push({
      id: "compat-env",
      name: `自定义兼容 (${process.env.LUPUS_MODEL})`,
      description: `BaseURL: ${process.env.LUPUS_BASE_URL}`,
      mode: "ai",
      models: [
        {
          label: process.env.LUPUS_MODEL,
          modelConfig: {
            ...envDefaults,
            provider: "openai-compatible",
            modelId: process.env.LUPUS_MODEL,
            baseURL: process.env.LUPUS_BASE_URL,
            apiKey: process.env.LUPUS_API_KEY ?? process.env.OPENAI_API_KEY,
          },
        },
      ],
    });
  }

  // Detected provider env vars
  const detectedSpecs: SeatModelSpec[] = [];
  for (const item of DEFAULT_ENV_MODELS) {
    if (process.env[item.envKey]) {
      const baseSpec = item.buildSpec();
      const specWithDefaults: SeatModelSpec = {
        ...baseSpec,
        modelConfig: {
          ...envDefaults,
          ...baseSpec.modelConfig,
        },
      };
      detectedSpecs.push(specWithDefaults);
      profiles.push({
        id: item.id,
        name: item.name,
        description: `已检测到 ${item.envKey}`,
        mode: "ai",
        models: [specWithDefaults],
      });
    }
  }

  if (detectedSpecs.length >= 2) {
    profiles.splice(1, 0, {
      id: "mixed-arena",
      name: `多模型混战 (${detectedSpecs.map((s) => s.label).join(" / ")})`,
      description: "按座位轮流分配已配置的多家模型进行对抗",
      mode: "ai",
      models: detectedSpecs,
    });
  }

  return profiles;
}

export function discoverDefaultThemeName(): string | undefined {
  if (process.env.LUPUS_THEME) {
    return process.env.LUPUS_THEME;
  }
  const customConfigPath = resolve(process.cwd(), "lupus.config.json");
  if (existsSync(customConfigPath)) {
    try {
      const parsed = JSON.parse(
        readFileSync(customConfigPath, "utf8"),
      ) as CustomConfigFile;
      if (typeof parsed.theme === "string" && parsed.theme.trim()) {
        return parsed.theme.trim();
      }
    } catch {
      // Ignore malformed config
    }
  }
  return undefined;
}

export function getReplayDir(): string {
  return resolve(process.cwd(), "replays");
}

export function listReplayFiles(): Array<{ name: string; path: string }> {
  const dir = getReplayDir();
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".jsonl"))
      .sort()
      .reverse()
      .map((name) => ({ name, path: join(dir, name) }));
  } catch {
    return [];
  }
}
