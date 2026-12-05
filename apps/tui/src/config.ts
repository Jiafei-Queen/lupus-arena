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

export type GameMode = "god" | "human" | "god_human";

export function isGameMode(value: unknown): value is GameMode {
  return value === "god" || value === "human" || value === "god_human";
}

export function isHumanMode(mode: GameMode): boolean {
  return mode === "human" || mode === "god_human";
}

export interface GameLaunchConfig {
  presetId: PresetId;
  mode: GameMode;
  humanSeat: SeatId;
  humanName: string;
  profileId: string;
  saveReplay: boolean;
  seed?: number;
}

export interface TuiSettings {
  presetId: PresetId;
  mode: GameMode;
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
  mode: "god",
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

export function getLocalProfilesConfigPath(cwd: string = process.cwd()): string {
  return resolve(cwd, "lupus.profiles.json");
}

export function getEnvConfigPath(cwd: string = process.cwd()): string {
  return resolve(cwd, ".env");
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

type JsonObjectReadResult =
  | { ok: true; exists: false; rawText: null; value: null }
  | { ok: true; exists: true; rawText: string; value: Record<string, unknown> }
  | { ok: false; rawText: string | null; error: string };

function readJsonObjectResult(filePath: string): JsonObjectReadResult {
  if (!existsSync(filePath)) {
    return { ok: true, exists: false, rawText: null, value: null };
  }
  let rawText: string;
  try {
    rawText = readFileSync(filePath, "utf8");
  } catch (err) {
    return {
      ok: false,
      rawText: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (!rawText.trim()) {
    return {
      ok: false,
      rawText,
      error: "配置文件为空",
    };
  }
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return {
        ok: true,
        exists: true,
        rawText,
        value: parsed as Record<string, unknown>,
      };
    }
    return {
      ok: false,
      rawText,
      error: "根节点必须是 JSON 对象",
    };
  } catch (err) {
    return {
      ok: false,
      rawText,
      error: `JSON 语法错误: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function readJsonObject(filePath: string): Record<string, unknown> | null {
  const res = readJsonObjectResult(filePath);
  return res.ok ? res.value : null;
}

export type TuiSettingsLoadResult =
  | { ok: true; exists: boolean; rawText: string | null; settings: TuiSettings }
  | { ok: false; rawText: string | null; error: string };

export function parseTuiSettingsObject(
  raw: TuiConfigFile | null,
  env: NodeJS.ProcessEnv = process.env,
): TuiSettings {
  const presetId: PresetId = isPresetId(raw?.presetId)
    ? raw.presetId
    : DEFAULT_TUI_SETTINGS.presetId;
  const seatCount = PRESETS[presetId].roles.length;
  const mode: GameMode = isGameMode(raw?.mode)
    ? raw.mode
    : raw?.mode === "spectator"
      ? "god"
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
  const rawTheme = env.LUPUS_THEME || raw?.theme;
  const theme = resolveThemeId(rawTheme);
  const rawDayNightTheme = env.LUPUS_DAY_NIGHT_THEME || raw?.dayNightTheme;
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

export function loadTuiSettingsResult(
  configPath: string = getTuiConfigPath(),
  env: NodeJS.ProcessEnv = process.env,
): TuiSettingsLoadResult {
  const readRes = readJsonObjectResult(configPath);
  if (!readRes.ok) {
    return readRes;
  }
  return {
    ok: true,
    exists: readRes.exists,
    rawText: readRes.rawText,
    settings: parseTuiSettingsObject(readRes.value as TuiConfigFile | null, env),
  };
}

export function loadTuiSettings(
  configPath: string = getTuiConfigPath(),
  env: NodeJS.ProcessEnv = process.env,
): TuiSettings {
  const res = loadTuiSettingsResult(configPath, env);
  return res.ok ? res.settings : parseTuiSettingsObject(null, env);
}

export function areTuiSettingsEqual(a: TuiSettings, b: TuiSettings): boolean {
  return (
    a.presetId === b.presetId &&
    a.mode === b.mode &&
    a.humanSeat === b.humanSeat &&
    a.humanName === b.humanName &&
    a.profileId === b.profileId &&
    a.theme === b.theme &&
    a.dayNightTheme === b.dayNightTheme &&
    a.saveReplay === b.saveReplay &&
    a.messageWidth === b.messageWidth &&
    a.messageAlign === b.messageAlign &&
    a.scrollLines === b.scrollLines &&
    a.sidebarPosition === b.sidebarPosition &&
    a.sidebarWidth === b.sidebarWidth &&
    a.sidebarSplitPercent === b.sidebarSplitPercent &&
    a.chatInputHeight === b.chatInputHeight &&
    a.feedHeight === b.feedHeight
  );
}

export function saveTuiSettings(
  settings: Partial<TuiSettings>,
  configPath: string = getTuiConfigPath(),
): string | null {
  try {
    const existing = readJsonObject(configPath) ?? {};
    const merged: Record<string, unknown> = { ...existing };

    if (settings.presetId !== undefined && isPresetId(settings.presetId)) {
      merged.presetId = settings.presetId;
    }
    if (isGameMode(settings.mode)) {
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

    const serialized = `${JSON.stringify(merged, null, 2)}\n`;
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, serialized, "utf8");
    return serialized;
  } catch {
    // Ignore filesystem errors so TUI never crashes on read-only environments
    return null;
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

function parseEnvHeaders(
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> | undefined {
  const obj = parseEnvJsonObject(env.LUPUS_HEADERS);
  if (!obj) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function getEnvRequestDefaults(
  env: NodeJS.ProcessEnv = process.env,
): Partial<AgentModelConfig> {
  return {
    temperature: parseOptionalNumber(env.LUPUS_TEMPERATURE ?? env.LUPUS_TEMP),
    topP: parseOptionalNumber(env.LUPUS_TOP_P),
    topK: parseOptionalNumber(env.LUPUS_TOP_K),
    maxTokens: parseOptionalNumber(env.LUPUS_MAX_TOKENS),
    presencePenalty: parseOptionalNumber(env.LUPUS_PRESENCE_PENALTY),
    frequencyPenalty: parseOptionalNumber(env.LUPUS_FREQUENCY_PENALTY),
    seed: parseOptionalNumber(env.LUPUS_SEED),
    reasoningEffort: (env.LUPUS_REASONING_EFFORT || undefined) as
      | ReasoningEffort
      | undefined,
    headers: parseEnvHeaders(env),
    extraBody: parseEnvJsonObject(env.LUPUS_EXTRA_BODY),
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
  buildSpec: (env: NodeJS.ProcessEnv) => SeatModelSpec;
}> = [
  {
    envKey: "OPENAI_API_KEY",
    id: "openai",
    name: "OpenAI Responses (gpt-4.1-mini)",
    buildSpec: (env) => ({
      label: env.LUPUS_OPENAI_MODEL ?? "gpt-4.1-mini",
      modelConfig: {
        provider: "openai",
        modelId: env.LUPUS_OPENAI_MODEL ?? "gpt-4.1-mini",
      },
    }),
  },
  {
    envKey: "ANTHROPIC_API_KEY",
    id: "anthropic",
    name: "Anthropic (claude-sonnet-4)",
    buildSpec: (env) => ({
      label: env.LUPUS_ANTHROPIC_MODEL ?? "claude-sonnet-4",
      modelConfig: {
        provider: "anthropic",
        modelId: env.LUPUS_ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514",
      },
    }),
  },
  {
    envKey: "GOOGLE_GENERATIVE_AI_API_KEY",
    id: "google",
    name: "Google (gemini-2.5-flash)",
    buildSpec: (env) => ({
      label: env.LUPUS_GOOGLE_MODEL ?? "gemini-2.5-flash",
      modelConfig: {
        provider: "google",
        modelId: env.LUPUS_GOOGLE_MODEL ?? "gemini-2.5-flash",
      },
    }),
  },
  {
    envKey: "DEEPSEEK_API_KEY",
    id: "deepseek",
    name: "DeepSeek (openai-compatible)",
    buildSpec: (env) => ({
      label: env.LUPUS_DEEPSEEK_MODEL ?? "deepseek-chat",
      modelConfig: {
        provider: "openai-compatible",
        modelId: env.LUPUS_DEEPSEEK_MODEL ?? "deepseek-chat",
        baseURL: "https://api.deepseek.com/v1",
        apiKey: env.DEEPSEEK_API_KEY,
      },
    }),
  },
  {
    envKey: "OPENROUTER_API_KEY",
    id: "openrouter",
    name: "OpenRouter (openai-compatible)",
    buildSpec: (env) => ({
      label: env.LUPUS_OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
      modelConfig: {
        provider: "openai-compatible",
        modelId: env.LUPUS_OPENROUTER_MODEL ?? "openai/gpt-4o-mini",
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: env.OPENROUTER_API_KEY,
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
  env: NodeJS.ProcessEnv,
  ...layers: Array<RequestParamsConfig | undefined>
): number | undefined {
  let resolved = parseOptionalNonNegInt(env.LUPUS_MAX_RETRIES);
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

export interface DiscoverProfilesOptions {
  profilesPath?: string;
  localProfilesPath?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

type CustomProfilesLoadResult =
  | {
      ok: true;
      profiles: LineupProfile[];
      sourcePath: string | null;
      rawText: string | null;
    }
  | {
      ok: false;
      error: string;
      sourcePath: string;
      rawText: string | null;
    };

function loadCustomConfigProfilesResult(
  options: DiscoverProfilesOptions = {},
): CustomProfilesLoadResult {
  const env = options.env ?? process.env;
  const candidates: string[] = [];
  if (options.localProfilesPath) {
    candidates.push(options.localProfilesPath);
  } else if (!options.profilesPath) {
    candidates.push(getLocalProfilesConfigPath(options.cwd));
  }
  if (options.profilesPath) {
    candidates.push(options.profilesPath);
  } else {
    candidates.push(getProfilesConfigPath(process.platform, env));
  }

  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    const readRes = readJsonObjectResult(filePath);
    if (!readRes.ok) {
      return {
        ok: false,
        error: readRes.error,
        sourcePath: filePath,
        rawText: readRes.rawText,
      };
    }
    const raw = readRes.value as ProfilesConfigFile;
    if (raw.profiles !== undefined && !Array.isArray(raw.profiles)) {
      return {
        ok: false,
        error: `"profiles" 字段必须是数组`,
        sourcePath: filePath,
        rawText: readRes.rawText,
      };
    }
    const envDefaults = getEnvRequestDefaults(env);
    const list = Array.isArray(raw.profiles) ? raw.profiles : [];
    const customProfiles = list
      .filter((p) => p && p.id && p.name && Array.isArray(p.models) && p.models.length > 0)
      .map((p) => ({
        id: `custom:${p.id}`,
        name: `${p.name} (配置)`,
        description: p.description ?? `来自 ${filePath}`,
        mode: "ai" as const,
        models: p.models.map((m) => ({
          label: m.label ?? m.modelId,
          persona: m.persona,
          maxRetries: resolveMaxRetries(env, raw.defaults, p, m),
          modelConfig: {
            ...mergeRequestParams(envDefaults, raw.defaults, p, m),
            provider: m.provider,
            modelId: m.modelId,
            apiKey: m.apiKey,
            baseURL: m.baseURL,
          },
        })),
      }));

    return {
      ok: true,
      profiles: customProfiles,
      sourcePath: filePath,
      rawText: readRes.rawText,
    };
  }
  return { ok: true, profiles: [], sourcePath: null, rawText: null };
}

export type ProfilesLoadResult =
  | {
      ok: true;
      profiles: LineupProfile[];
      sourcePath: string | null;
      rawText: string | null;
    }
  | {
      ok: false;
      error: string;
      sourcePath: string;
      rawText: string | null;
    };

function buildAllLineupProfiles(
  customProfiles: LineupProfile[],
  env: NodeJS.ProcessEnv = process.env,
): LineupProfile[] {
  const profiles: LineupProfile[] = [
    {
      id: "demo",
      name: "Demo 演示机器人 (免 API Key)",
      description: "内置规则脚本机器人，带流式中文思路与发言，适合直接体验与调试",
      mode: "demo",
    },
  ];

  // Custom config profiles first (after demo)
  profiles.push(...customProfiles);

  const envDefaults = getEnvRequestDefaults(env);
  const envMaxRetries = resolveMaxRetries(env);

  // Custom OpenAI-compatible env
  if (env.LUPUS_BASE_URL && env.LUPUS_MODEL) {
    profiles.push({
      id: "compat-env",
      name: `自定义兼容 (${env.LUPUS_MODEL})`,
      description: `BaseURL: ${env.LUPUS_BASE_URL}`,
      mode: "ai",
      models: [
        {
          label: env.LUPUS_MODEL,
          maxRetries: envMaxRetries,
          modelConfig: {
            ...envDefaults,
            provider: "openai-compatible",
            modelId: env.LUPUS_MODEL,
            baseURL: env.LUPUS_BASE_URL,
            apiKey: env.LUPUS_API_KEY ?? env.OPENAI_API_KEY,
          },
        },
      ],
    });
  }

  // Detected provider env vars
  const detectedSpecs: SeatModelSpec[] = [];
  for (const item of DEFAULT_ENV_MODELS) {
    if (env[item.envKey]) {
      const baseSpec = item.buildSpec(env);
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

export function discoverLineupProfilesResult(
  options: DiscoverProfilesOptions = {},
): ProfilesLoadResult {
  const env = options.env ?? process.env;
  const customRes = loadCustomConfigProfilesResult(options);
  if (!customRes.ok) {
    return customRes;
  }
  return {
    ok: true,
    profiles: buildAllLineupProfiles(customRes.profiles, env),
    sourcePath: customRes.sourcePath,
    rawText: customRes.rawText,
  };
}

export function discoverLineupProfiles(
  profilesPath?: string,
  env: NodeJS.ProcessEnv = process.env,
): LineupProfile[] {
  const res = discoverLineupProfilesResult({ profilesPath, env });
  return res.ok ? res.profiles : buildAllLineupProfiles([], env);
}

/**
 * Parses standard `.env` file syntax (`KEY=VALUE`, optional `export `, single/double quotes, `#` comments).
 */
export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const line = trimmed.startsWith("export ")
      ? trimmed.slice("export ".length).trimStart()
      : trimmed;

    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eqIdx + 1).trim();
    if (value.startsWith('"')) {
      let parsed = "";
      let escaped = false;
      for (let i = 1; i < value.length; i++) {
        const ch = value[i]!;
        if (escaped) {
          if (ch === "n") parsed += "\n";
          else if (ch === "r") parsed += "\r";
          else if (ch === "t") parsed += "\t";
          else parsed += ch;
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          break;
        } else {
          parsed += ch;
        }
      }
      value = parsed;
    } else if (value.startsWith("'")) {
      const endQuote = value.indexOf("'", 1);
      value = endQuote >= 0 ? value.slice(1, endQuote) : value.slice(1);
    } else {
      const commentIdx = value.search(/\s+#/);
      if (commentIdx >= 0) {
        value = value.slice(0, commentIdx).trimEnd();
      }
    }

    result[key] = value;
  }

  return result;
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
