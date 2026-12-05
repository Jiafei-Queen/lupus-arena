import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PRESETS } from "@lupus/core";
import type { PresetId, SeatId } from "@lupus/protocol";
import type {
  AgentModelConfig,
  ProviderKind,
  ProviderOptionsMap,
  ReasoningEffort,
} from "@lupus/runtime";
import {
  DEFAULT_DAY_NIGHT_THEME,
  DEFAULT_THEME_ID,
  resolveDayNightThemeMode,
  resolveThemeId,
  type DayNightThemeMode,
  type ThemeId,
} from "./theme.ts";

export type MessageAlign = "left" | "center" | "right";
export type SidebarPosition = "left" | "right";

export const DEFAULT_MESSAGE_WIDTH = 76;
export const MIN_MESSAGE_WIDTH = 40;
export const MAX_MESSAGE_WIDTH = 200;
export const MESSAGE_WIDTH_STEP = 4;

export const DEFAULT_MESSAGE_ALIGN: MessageAlign = "left";

export const DEFAULT_SCROLL_LINES = 3;
export const MIN_SCROLL_LINES = 1;
export const MAX_SCROLL_LINES = 20;

export const DEFAULT_SIDEBAR_POSITION: SidebarPosition = "left";

export const DEFAULT_SIDEBAR_WIDTH = 34;
export const MIN_SIDEBAR_WIDTH = 22;
export const MAX_SIDEBAR_WIDTH = 64;
export const SIDEBAR_WIDTH_STEP = 2;

export const DEFAULT_SIDEBAR_SPLIT_PERCENT = 50;
export const MIN_SIDEBAR_SPLIT_PERCENT = 20;
export const MAX_SIDEBAR_SPLIT_PERCENT = 80;
export const SIDEBAR_SPLIT_STEP = 5;

export const DEFAULT_CHAT_INPUT_HEIGHT = 2;
export const MIN_CHAT_INPUT_HEIGHT = 1;
export const MAX_CHAT_INPUT_HEIGHT = 12;

export const DEFAULT_FEED_HEIGHT = 0; // 0 = auto (fill remaining height)
export const MIN_FEED_HEIGHT = 6;
export const MAX_FEED_HEIGHT = 120;

export interface SeatModelSpec {
  label: string;
  modelConfig: AgentModelConfig;
  persona?: string;
  maxRetries?: number;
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

export interface TuiSettings {
  presetId: PresetId;
  mode: "spectator" | "human";
  humanSeat: SeatId;
  humanName: string;
  profileId: string;
  theme: ThemeId;
  dayNightTheme: DayNightThemeMode;
  saveReplay: boolean;
  messageWidth: number;
  messageAlign: MessageAlign;
  scrollLines: number;
  sidebarPosition: SidebarPosition;
  sidebarWidth: number;
  sidebarSplitPercent: number;
  chatInputHeight: number;
  feedHeight: number;
}

export const DEFAULT_TUI_SETTINGS: TuiSettings = {
  presetId: "6p-standard",
  mode: "spectator",
  humanSeat: 1,
  humanName: "玩家",
  profileId: "demo",
  theme: DEFAULT_THEME_ID,
  dayNightTheme: DEFAULT_DAY_NIGHT_THEME,
  saveReplay: true,
  messageWidth: DEFAULT_MESSAGE_WIDTH,
  messageAlign: DEFAULT_MESSAGE_ALIGN,
  scrollLines: DEFAULT_SCROLL_LINES,
  sidebarPosition: DEFAULT_SIDEBAR_POSITION,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  sidebarSplitPercent: DEFAULT_SIDEBAR_SPLIT_PERCENT,
  chatInputHeight: DEFAULT_CHAT_INPUT_HEIGHT,
  feedHeight: DEFAULT_FEED_HEIGHT,
};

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
  maxRetries?: number;
  max_retries?: number;
}

interface CustomModelEntry extends RequestParamsConfig {
  label?: string;
  provider: ProviderKind;
  modelId: string;
  apiKey?: string;
  baseURL?: string;
  persona?: string;
}

interface TuiConfigFile {
  presetId?: string;
  mode?: string;
  humanSeat?: number;
  humanName?: string;
  profileId?: string;
  theme?: string;
  dayNightTheme?: string;
  saveReplay?: boolean;
  messageWidth?: number;
  messageAlign?: string;
  scrollLines?: number;
  sidebarPosition?: string;
  sidebarWidth?: number;
  sidebarSplitPercent?: number;
  chatInputHeight?: number;
  feedHeight?: number;
  [key: string]: unknown;
}

interface ProfilesConfigFile {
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

export function getLupusConfigDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = homedir(),
): string {
  if (platform === "win32") {
    const appData = env.APPDATA || join(homeDir, "AppData", "Roaming");
    return join(appData, "lupus");
  }
  if (env.XDG_CONFIG_HOME) {
    return join(env.XDG_CONFIG_HOME, "lupus");
  }
  return join(env.HOME || homeDir, ".config", "lupus");
}

export function getTuiConfigPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = homedir(),
): string {
  return join(getLupusConfigDir(platform, env, homeDir), "tui.json");
}

export function getProfilesConfigPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = homedir(),
): string {
  return join(getLupusConfigDir(platform, env, homeDir), "profiles.json");
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function isPresetId(value: unknown): value is PresetId {
  return typeof value === "string" && value in PRESETS;
}

function isMessageAlign(value: unknown): value is MessageAlign {
  return value === "left" || value === "center" || value === "right";
}

function isSidebarPosition(value: unknown): value is SidebarPosition {
  return value === "left" || value === "right";
}

function clampFeedHeightSetting(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_FEED_HEIGHT;
  }
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  return Math.max(MIN_FEED_HEIGHT, Math.min(MAX_FEED_HEIGHT, rounded));
}

function readJsonObject(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed config file
  }
  return null;
}

export function loadTuiSettings(configPath: string = getTuiConfigPath()): TuiSettings {
  const raw = readJsonObject(configPath) as TuiConfigFile | null;
  const presetId: PresetId = isPresetId(raw?.presetId)
    ? raw.presetId
    : DEFAULT_TUI_SETTINGS.presetId;
  const seatCount = PRESETS[presetId].roles.length;
  const mode: "spectator" | "human" =
    raw?.mode === "human" || raw?.mode === "spectator"
      ? raw.mode
      : DEFAULT_TUI_SETTINGS.mode;
  const humanSeat = clampInt(
    raw?.humanSeat,
    1,
    seatCount,
    DEFAULT_TUI_SETTINGS.humanSeat,
  );
  const humanName =
    typeof raw?.humanName === "string" && raw.humanName.trim()
      ? raw.humanName.trim()
      : DEFAULT_TUI_SETTINGS.humanName;
  const profileId =
    typeof raw?.profileId === "string" && raw.profileId.trim()
      ? raw.profileId.trim()
      : DEFAULT_TUI_SETTINGS.profileId;
  const rawTheme = process.env.LUPUS_THEME || raw?.theme;
  const theme = resolveThemeId(rawTheme);
  const rawDayNightTheme = process.env.LUPUS_DAY_NIGHT_THEME || raw?.dayNightTheme;
  const dayNightTheme = resolveDayNightThemeMode(rawDayNightTheme);
  const saveReplay =
    typeof raw?.saveReplay === "boolean"
      ? raw.saveReplay
      : DEFAULT_TUI_SETTINGS.saveReplay;
  const messageWidth = clampInt(
    raw?.messageWidth,
    MIN_MESSAGE_WIDTH,
    MAX_MESSAGE_WIDTH,
    DEFAULT_TUI_SETTINGS.messageWidth,
  );
  const messageAlign: MessageAlign = isMessageAlign(raw?.messageAlign)
    ? raw.messageAlign
    : DEFAULT_TUI_SETTINGS.messageAlign;
  const scrollLines = clampInt(
    raw?.scrollLines,
    MIN_SCROLL_LINES,
    MAX_SCROLL_LINES,
    DEFAULT_TUI_SETTINGS.scrollLines,
  );
  const sidebarPosition: SidebarPosition = isSidebarPosition(raw?.sidebarPosition)
    ? raw.sidebarPosition
    : DEFAULT_TUI_SETTINGS.sidebarPosition;
  const sidebarWidth = clampInt(
    raw?.sidebarWidth,
    MIN_SIDEBAR_WIDTH,
    MAX_SIDEBAR_WIDTH,
    DEFAULT_TUI_SETTINGS.sidebarWidth,
  );
  const sidebarSplitPercent = clampInt(
    raw?.sidebarSplitPercent,
    MIN_SIDEBAR_SPLIT_PERCENT,
    MAX_SIDEBAR_SPLIT_PERCENT,
    DEFAULT_TUI_SETTINGS.sidebarSplitPercent,
  );
  const chatInputHeight = clampInt(
    raw?.chatInputHeight,
    MIN_CHAT_INPUT_HEIGHT,
    MAX_CHAT_INPUT_HEIGHT,
    DEFAULT_TUI_SETTINGS.chatInputHeight,
  );
  const feedHeight = clampFeedHeightSetting(raw?.feedHeight);

  return {
    presetId,
    mode,
    humanSeat,
    humanName,
    profileId,
    theme,
    dayNightTheme,
    saveReplay,
    messageWidth,
    messageAlign,
    scrollLines,
    sidebarPosition,
    sidebarWidth,
    sidebarSplitPercent,
    chatInputHeight,
    feedHeight,
  };
}

export function saveTuiSettings(
  settings: Partial<TuiSettings>,
  configPath: string = getTuiConfigPath(),
): void {
  try {
    const existing = readJsonObject(configPath) ?? {};
    const merged: Record<string, unknown> = { ...existing };

    if (settings.presetId !== undefined && isPresetId(settings.presetId)) {
      merged.presetId = settings.presetId;
    }
    if (settings.mode === "spectator" || settings.mode === "human") {
      merged.mode = settings.mode;
    }
    if (settings.humanSeat !== undefined) {
      const targetPreset: PresetId = isPresetId(merged.presetId)
        ? merged.presetId
        : DEFAULT_TUI_SETTINGS.presetId;
      const maxSeat = PRESETS[targetPreset].roles.length;
      merged.humanSeat = clampInt(settings.humanSeat, 1, maxSeat, 1);
    }
    if (typeof settings.humanName === "string" && settings.humanName.trim()) {
      merged.humanName = settings.humanName.trim();
    }
    if (typeof settings.profileId === "string" && settings.profileId.trim()) {
      merged.profileId = settings.profileId.trim();
    }
    if (settings.theme !== undefined) {
      merged.theme = resolveThemeId(settings.theme);
    }
    if (settings.dayNightTheme !== undefined) {
      merged.dayNightTheme = resolveDayNightThemeMode(settings.dayNightTheme);
    }
    if (typeof settings.saveReplay === "boolean") {
      merged.saveReplay = settings.saveReplay;
    }
    if (settings.messageWidth !== undefined) {
      merged.messageWidth = clampInt(
        settings.messageWidth,
        MIN_MESSAGE_WIDTH,
        MAX_MESSAGE_WIDTH,
        DEFAULT_MESSAGE_WIDTH,
      );
    }
    if (settings.messageAlign !== undefined && isMessageAlign(settings.messageAlign)) {
      merged.messageAlign = settings.messageAlign;
    }
    if (settings.scrollLines !== undefined) {
      merged.scrollLines = clampInt(
        settings.scrollLines,
        MIN_SCROLL_LINES,
        MAX_SCROLL_LINES,
        DEFAULT_SCROLL_LINES,
      );
    }
    if (
      settings.sidebarPosition !== undefined &&
      isSidebarPosition(settings.sidebarPosition)
    ) {
      merged.sidebarPosition = settings.sidebarPosition;
    }
    if (settings.sidebarWidth !== undefined) {
      merged.sidebarWidth = clampInt(
        settings.sidebarWidth,
        MIN_SIDEBAR_WIDTH,
        MAX_SIDEBAR_WIDTH,
        DEFAULT_SIDEBAR_WIDTH,
      );
    }
    if (settings.sidebarSplitPercent !== undefined) {
      merged.sidebarSplitPercent = clampInt(
        settings.sidebarSplitPercent,
        MIN_SIDEBAR_SPLIT_PERCENT,
        MAX_SIDEBAR_SPLIT_PERCENT,
        DEFAULT_SIDEBAR_SPLIT_PERCENT,
      );
    }
    if (settings.chatInputHeight !== undefined) {
      merged.chatInputHeight = clampInt(
        settings.chatInputHeight,
        MIN_CHAT_INPUT_HEIGHT,
        MAX_CHAT_INPUT_HEIGHT,
        DEFAULT_CHAT_INPUT_HEIGHT,
      );
    }
    if (settings.feedHeight !== undefined) {
      merged.feedHeight = clampFeedHeightSetting(settings.feedHeight);
    }

    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  } catch {
    // Ignore filesystem errors so TUI never crashes on read-only environments
  }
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

function parseOptionalNonNegInt(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  if (typeof val === "string" && val.trim()) {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  return undefined;
}

function resolveMaxRetries(
  ...layers: Array<RequestParamsConfig | undefined>
): number | undefined {
  let resolved = parseOptionalNonNegInt(process.env.LUPUS_MAX_RETRIES);
  for (const layer of layers) {
    if (!layer) continue;
    const candidate = parseOptionalNonNegInt(
      layer.maxRetries ?? layer.max_retries,
    );
    if (candidate !== undefined) {
      resolved = candidate;
    }
  }
  return resolved;
}

function loadCustomConfigProfiles(profilesPath?: string): LineupProfile[] {
  const candidates = profilesPath
    ? [profilesPath]
    : [resolve(process.cwd(), "lupus.profiles.json"), getProfilesConfigPath()];

  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const raw = JSON.parse(readFileSync(filePath, "utf8")) as ProfilesConfigFile;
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
            maxRetries: resolveMaxRetries(raw.defaults, p, m),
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

export function discoverLineupProfiles(profilesPath?: string): LineupProfile[] {
  const profiles: LineupProfile[] = [
    {
      id: "demo",
      name: "Demo 演示机器人 (免 API Key)",
      description: "内置规则脚本机器人，带流式中文思路与发言，适合直接体验与调试",
      mode: "demo",
    },
  ];

  // Custom config profiles first (after demo)
  profiles.push(...loadCustomConfigProfiles(profilesPath));

  const envDefaults = getEnvRequestDefaults();
  const envMaxRetries = resolveMaxRetries();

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
          maxRetries: envMaxRetries,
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
        maxRetries: baseSpec.maxRetries ?? envMaxRetries,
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

export function discoverDefaultThemeName(configPath: string = getTuiConfigPath()): string | undefined {
  if (process.env.LUPUS_THEME) {
    return process.env.LUPUS_THEME;
  }
  const parsed = readJsonObject(configPath) as TuiConfigFile | null;
  if (typeof parsed?.theme === "string" && parsed.theme.trim()) {
    return parsed.theme.trim();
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
