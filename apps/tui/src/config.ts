import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { PresetId, SeatId } from "@lupus/protocol";
import type { AgentModelConfig, ProviderKind } from "@lupus/runtime";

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

interface CustomConfigFile {
  profiles?: Array<{
    id: string;
    name: string;
    description?: string;
    models: Array<{
      label?: string;
      provider: ProviderKind;
      modelId: string;
      apiKey?: string;
      baseURL?: string;
      temperature?: number;
      maxTokens?: number;
      useResponsesApi?: boolean;
      persona?: string;
    }>;
  }>;
}

const DEFAULT_ENV_MODELS: Array<{
  envKey: string;
  id: string;
  name: string;
  spec: SeatModelSpec;
}> = [
  {
    envKey: "OPENAI_API_KEY",
    id: "openai",
    name: "OpenAI (gpt-4.1-mini)",
    spec: {
      label: "gpt-4.1-mini",
      modelConfig: {
        provider: "openai",
        modelId: process.env.LUPUS_OPENAI_MODEL ?? "gpt-4.1-mini",
        useResponsesApi: true,
      },
    },
  },
  {
    envKey: "ANTHROPIC_API_KEY",
    id: "anthropic",
    name: "Anthropic (claude-sonnet-4)",
    spec: {
      label: "claude-sonnet-4",
      modelConfig: {
        provider: "anthropic",
        modelId:
          process.env.LUPUS_ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514",
      },
    },
  },
  {
    envKey: "GOOGLE_GENERATIVE_AI_API_KEY",
    id: "google",
    name: "Google (gemini-2.5-flash)",
    spec: {
      label: "gemini-2.5-flash",
      modelConfig: {
        provider: "google",
        modelId: process.env.LUPUS_GOOGLE_MODEL ?? "gemini-2.5-flash",
      },
    },
  },
  {
    envKey: "DEEPSEEK_API_KEY",
    id: "deepseek",
    name: "DeepSeek (deepseek-chat)",
    spec: {
      label: "deepseek-chat",
      modelConfig: {
        provider: "deepseek",
        modelId: process.env.LUPUS_DEEPSEEK_MODEL ?? "deepseek-chat",
      },
    },
  },
  {
    envKey: "OPENROUTER_API_KEY",
    id: "openrouter",
    name: "OpenRouter (gpt-4o-mini)",
    spec: {
      label: "or/gpt-4o-mini",
      modelConfig: {
        provider: "openrouter",
        modelId: process.env.LUPUS_OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
      },
    },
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
              provider: m.provider,
              modelId: m.modelId,
              apiKey: m.apiKey,
              baseURL: m.baseURL,
              temperature: m.temperature,
              maxTokens: m.maxTokens,
              useResponsesApi: m.useResponsesApi,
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
      detectedSpecs.push(item.spec);
      profiles.push({
        id: item.id,
        name: item.name,
        description: `已检测到 ${item.envKey}`,
        mode: "ai",
        models: [item.spec],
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
