import { PRESETS } from "@lupus/core";
import type { PresetId } from "@lupus/protocol";
import { useKeyboard } from "@opentui/react";
import { useState, type ReactNode } from "react";
import {
  isHumanMode,
  listReplayFiles,
  MAX_CHAT_INPUT_HEIGHT,
  MAX_FEED_HEIGHT,
  MAX_MESSAGE_WIDTH,
  MAX_SCROLL_LINES,
  MAX_SIDEBAR_SPLIT_PERCENT,
  MAX_SIDEBAR_WIDTH,
  MESSAGE_WIDTH_STEP,
  MIN_CHAT_INPUT_HEIGHT,
  MIN_FEED_HEIGHT,
  MIN_MESSAGE_WIDTH,
  MIN_SCROLL_LINES,
  MIN_SIDEBAR_SPLIT_PERCENT,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_SPLIT_STEP,
  SIDEBAR_WIDTH_STEP,
  type GameLaunchConfig,
  type GameMode,
  type LineupProfile,
  type MessageAlign,
  type SidebarPosition,
  type TuiSettings,
} from "../config.ts";
import type { ConfigNotice } from "../config-watcher.ts";
import {
  DAY_NIGHT_THEME_LABELS,
  GLYPH,
  nextDayNightThemeMode,
  resolvePhaseTheme,
  THEME_IDS,
  THICK_RAIL_CHARS,
  useTheme,
} from "../theme.ts";
import { KeycapFooter } from "./ui.tsx";

interface LobbyProps {
  profiles: LineupProfile[];
  settings: TuiSettings;
  configNotice?: ConfigNotice | null;
  onReloadConfig?: () => void;
  onUpdateSettings: (patch: Partial<TuiSettings>) => void;
  onStartGame: (config: GameLaunchConfig) => void;
  onOpenReplay: (filePath: string) => void;
  onQuit: () => void;
}

const PRESET_IDS: PresetId[] = ["6p-standard", "9p-standard"];
const GAME_MODES: GameMode[] = ["god", "human", "god_human"];
const GAME_MODE_LABELS: Record<GameMode, string> = {
  god: "上帝模式（纯 AI 观战）",
  human: "人类模式（沉浸参战）",
  god_human: "上帝下凡（全知参战）",
};
const GAME_MODE_BADGES: Record<GameMode, string> = {
  god: " 观战 ",
  human: " 参战 ",
  god_human: " 下凡 ",
};
const MESSAGE_ALIGNS: MessageAlign[] = ["left", "center", "right"];
const MESSAGE_ALIGN_LABELS: Record<MessageAlign, string> = {
  left: "靠左",
  center: "居中",
  right: "靠右",
};
const SIDEBAR_POSITION_LABELS: Record<SidebarPosition, string> = {
  left: "左侧",
  right: "右侧",
};

type LobbyTab = "game" | "tui";

type MenuRow =
  | "preset"
  | "mode"
  | "humanSeat"
  | "profile"
  | "saveReplay"
  | "theme"
  | "dayNightTheme"
  | "messageAlign"
  | "messageWidth"
  | "scrollLines"
  | "sidebarPosition"
  | "sidebarWidth"
  | "sidebarSplitPercent"
  | "chatInputHeight"
  | "feedHeight"
  | "start"
  | "replay";

export function Lobby({
  profiles,
  settings,
  configNotice,
  onReloadConfig,
  onUpdateSettings,
  onStartGame,
  onOpenReplay,
  onQuit,
}: LobbyProps) {
  const { theme, themeId, systemPalette, cycleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<LobbyTab>("game");
  const [cursor, setCursor] = useState<number>(0);

  const {
    presetId,
    mode,
    humanSeat,
    humanName,
    profileId,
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
  } = settings;

  const profileIndex = Math.max(
    0,
    profiles.findIndex((p) => p.id === profileId),
  );

  const replays = listReplayFiles();
  const seatCount = PRESETS[presetId].roles.length;
  const clampedHumanSeat = Math.min(humanSeat, seatCount);
  const selectedProfile = profiles[profileIndex] ?? profiles[0]!;
  const themeIndex = THEME_IDS.indexOf(themeId) + 1;

  const gameRows: MenuRow[] = [
    "preset",
    "mode",
    ...(isHumanMode(mode) ? (["humanSeat"] as const) : []),
    "profile",
    "saveReplay",
  ];

  const tuiRows: MenuRow[] = [
    "theme",
    "dayNightTheme",
    "messageAlign",
    "messageWidth",
    "scrollLines",
    "sidebarPosition",
    "sidebarWidth",
    "sidebarSplitPercent",
    "chatInputHeight",
    "feedHeight",
  ];

  const tabRows = activeTab === "game" ? gameRows : tuiRows;
  const rows: MenuRow[] = [
    ...tabRows,
    "start",
    ...(replays.length > 0 ? (["replay"] as const) : []),
  ];

  const safeCursor = Math.min(cursor, rows.length - 1);
  const activeRow = rows[safeCursor] ?? "start";
  const isConfigFocused = activeRow !== "start" && activeRow !== "replay";

  const switchTab = (nextTab: LobbyTab) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setCursor(0);
  };

  const launchGame = () => {
    onStartGame({
      presetId,
      mode,
      humanSeat: clampedHumanSeat,
      humanName: humanName || "玩家",
      profileId: selectedProfile.id,
      saveReplay,
    });
  };

  const cycleRow = (row: MenuRow, dir: -1 | 1, wrapNumeric = false) => {
    switch (row) {
      case "preset": {
        const idx = PRESET_IDS.indexOf(presetId);
        const next = PRESET_IDS[(idx + dir + PRESET_IDS.length) % PRESET_IDS.length]!;
        const nextSeatCount = PRESETS[next].roles.length;
        onUpdateSettings({
          presetId: next,
          ...(humanSeat > nextSeatCount ? { humanSeat: 1 } : {}),
        });
        break;
      }
      case "mode": {
        const idx = GAME_MODES.indexOf(mode);
        const next = GAME_MODES[(idx + dir + GAME_MODES.length) % GAME_MODES.length]!;
        onUpdateSettings({ mode: next });
        break;
      }
      case "humanSeat":
        onUpdateSettings({
          humanSeat: ((clampedHumanSeat - 1 + dir + seatCount) % seatCount) + 1,
        });
        break;
      case "profile": {
        const nextIdx = (profileIndex + dir + profiles.length) % profiles.length;
        const nextProfile = profiles[nextIdx] ?? profiles[0]!;
        onUpdateSettings({ profileId: nextProfile.id });
        break;
      }
      case "saveReplay":
        onUpdateSettings({ saveReplay: !saveReplay });
        break;
      case "theme":
        cycleTheme(dir);
        break;
      case "dayNightTheme":
        onUpdateSettings({
          dayNightTheme: nextDayNightThemeMode(dayNightTheme, dir),
        });
        break;
      case "messageAlign": {
        const idx = MESSAGE_ALIGNS.indexOf(messageAlign);
        const next =
          MESSAGE_ALIGNS[(idx + dir + MESSAGE_ALIGNS.length) % MESSAGE_ALIGNS.length]!;
        onUpdateSettings({ messageAlign: next });
        break;
      }
      case "messageWidth": {
        let nextWidth = messageWidth + dir * MESSAGE_WIDTH_STEP;
        if (wrapNumeric && dir > 0 && messageWidth >= MAX_MESSAGE_WIDTH) {
          nextWidth = MIN_MESSAGE_WIDTH;
        } else {
          nextWidth = Math.max(
            MIN_MESSAGE_WIDTH,
            Math.min(MAX_MESSAGE_WIDTH, nextWidth),
          );
        }
        onUpdateSettings({ messageWidth: nextWidth });
        break;
      }
      case "scrollLines": {
        let nextLines = scrollLines + dir;
        if (wrapNumeric && dir > 0 && scrollLines >= MAX_SCROLL_LINES) {
          nextLines = MIN_SCROLL_LINES;
        } else {
          nextLines = Math.max(
            MIN_SCROLL_LINES,
            Math.min(MAX_SCROLL_LINES, nextLines),
          );
        }
        onUpdateSettings({ scrollLines: nextLines });
        break;
      }
      case "sidebarPosition":
        onUpdateSettings({
          sidebarPosition: sidebarPosition === "left" ? "right" : "left",
        });
        break;
      case "sidebarWidth": {
        let nextWidth = sidebarWidth + dir * SIDEBAR_WIDTH_STEP;
        if (wrapNumeric && dir > 0 && sidebarWidth >= MAX_SIDEBAR_WIDTH) {
          nextWidth = MIN_SIDEBAR_WIDTH;
        } else {
          nextWidth = Math.max(
            MIN_SIDEBAR_WIDTH,
            Math.min(MAX_SIDEBAR_WIDTH, nextWidth),
          );
        }
        onUpdateSettings({ sidebarWidth: nextWidth });
        break;
      }
      case "sidebarSplitPercent": {
        let nextPercent = sidebarSplitPercent + dir * SIDEBAR_SPLIT_STEP;
        if (
          wrapNumeric &&
          dir > 0 &&
          sidebarSplitPercent >= MAX_SIDEBAR_SPLIT_PERCENT
        ) {
          nextPercent = MIN_SIDEBAR_SPLIT_PERCENT;
        } else {
          nextPercent = Math.max(
            MIN_SIDEBAR_SPLIT_PERCENT,
            Math.min(MAX_SIDEBAR_SPLIT_PERCENT, nextPercent),
          );
        }
        onUpdateSettings({ sidebarSplitPercent: nextPercent });
        break;
      }
      case "chatInputHeight": {
        let nextHeight = chatInputHeight + dir;
        if (wrapNumeric && dir > 0 && chatInputHeight >= MAX_CHAT_INPUT_HEIGHT) {
          nextHeight = MIN_CHAT_INPUT_HEIGHT;
        } else {
          nextHeight = Math.max(
            MIN_CHAT_INPUT_HEIGHT,
            Math.min(MAX_CHAT_INPUT_HEIGHT, nextHeight),
          );
        }
        onUpdateSettings({ chatInputHeight: nextHeight });
        break;
      }
      case "feedHeight": {
        let nextHeight: number;
        if (feedHeight === 0) {
          nextHeight = dir > 0 ? MIN_FEED_HEIGHT : 0;
        } else {
          const candidate = feedHeight + dir * 2;
          if (candidate < MIN_FEED_HEIGHT) {
            nextHeight = 0;
          } else if (wrapNumeric && dir > 0 && feedHeight >= MAX_FEED_HEIGHT) {
            nextHeight = 0;
          } else {
            nextHeight = Math.min(MAX_FEED_HEIGHT, candidate);
          }
        }
        onUpdateSettings({ feedHeight: nextHeight });
        break;
      }
      case "start":
      case "replay":
        break;
    }
  };

  useKeyboard((key) => {
    if (key.name === "q" || key.name === "escape") {
      onQuit();
      return;
    }
    if (key.name === "tab") {
      switchTab(activeTab === "game" ? "tui" : "game");
      return;
    }
    if (key.name === "1") {
      switchTab("game");
      return;
    }
    if (key.name === "2") {
      switchTab("tui");
      return;
    }
    if (key.name === "c") {
      cycleTheme(1);
      return;
    }
    if (key.name === "n") {
      onUpdateSettings({
        dayNightTheme: nextDayNightThemeMode(dayNightTheme, 1),
      });
      return;
    }
    if (key.name === "r" && onReloadConfig) {
      onReloadConfig();
      return;
    }
    if (key.name === "up" || key.name === "k") {
      setCursor((c) => (c - 1 + rows.length) % rows.length);
      return;
    }
    if (key.name === "down" || key.name === "j") {
      setCursor((c) => (c + 1) % rows.length);
      return;
    }
    if (key.name === "left" || key.name === "h") {
      cycleRow(activeRow, -1);
      return;
    }
    if (key.name === "right" || key.name === "l") {
      cycleRow(activeRow, 1);
      return;
    }
    if (key.name === "return" || key.name === "space") {
      if (activeRow === "start") {
        launchGame();
      } else if (activeRow === "replay" && replays[0]) {
        onOpenReplay(replays[0].path);
      } else {
        cycleRow(activeRow, 1, true);
      }
    }
  });

  const renderRow = (
    row: MenuRow,
    label: string,
    value: string,
    extra?: ReactNode,
  ) => {
    const selected = activeRow === row;
    const rowIdx = rows.indexOf(row);
    return (
      <box
        key={row}
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
        flexShrink={0}
        height={1}
        paddingRight={2}
        backgroundColor={selected ? theme.bg.elevated : undefined}
        onMouseDown={() => {
          if (rowIdx < 0) return;
          if (selected) {
            cycleRow(row, 1, true);
          } else {
            setCursor(rowIdx);
          }
        }}
      >
        <box flexDirection="row" alignItems="center">
          <text selectable={false} fg={selected ? theme.border.focus : theme.bg.panel}>
            {selected ? `${GLYPH.bar} ` : "  "}
          </text>
          <text
            selectable={false}
            fg={selected ? theme.ink.primary : theme.ink.muted}
            width={12}
          >
            {selected ? <strong>{label}</strong> : label}
          </text>
          <text selectable={false}>
            {selected ? (
              <span fg={theme.ink.muted}>{`${GLYPH.prev} `}</span>
            ) : (
              <span>{"  "}</span>
            )}
            <span fg={selected ? theme.accent.gold : theme.ink.primary}>
              {selected ? <strong>{value}</strong> : value}
            </span>
            {selected ? (
              <span fg={theme.ink.muted}>{` ${GLYPH.selected}`}</span>
            ) : null}
          </text>
        </box>
        {extra ? <box flexShrink={0}>{extra}</box> : null}
      </box>
    );
  };

  const preset = PRESETS[presetId];
  const ruleLabel =
    preset.winCondition === "side_or_parity" ? "屠边或平票" : "屠边局";
  const dayPreview = resolvePhaseTheme(
    themeId,
    "day",
    dayNightTheme,
    systemPalette,
  );
  const nightPreview = resolvePhaseTheme(
    themeId,
    "night",
    dayNightTheme,
    systemPalette,
  );

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={theme.bg.canvas}
    >
      {/* Centered Architectural Stage */}
      <box
        flexGrow={1}
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
        paddingLeft={2}
        paddingRight={2}
      >
        <box flexDirection="column" width="100%" maxWidth={72} gap={1}>
          {/* Hero Wordmark Block */}
          <box
            flexDirection="column"
            flexShrink={0}
            paddingLeft={1}
            paddingRight={1}
          >
            <box flexDirection="row" alignItems="flex-end" gap={2}>
              <ascii-font text="LUPUS" font="tiny" color={theme.accent.gold} />
              <box flexDirection="column" paddingBottom={0}>
                <text>
                  <span bg={theme.accentTint.gold} fg={theme.accent.gold}>
                    <strong>{" AI 狼人杀对局终端 "}</strong>
                  </span>
                </text>
              </box>
            </box>
            <text fg={theme.ink.muted}>
              {"全量上下文对话  ·  单工具行动约束  ·  上帝模式 / 人类模式 / 上帝下凡"}
            </text>
          </box>

          {/* Floating Configuration Card split into 2 tabs: 游戏 | TUI 设置 */}
          <box
            backgroundColor={theme.bg.panel}
            flexDirection="column"
            flexShrink={0}
          >
            {/* Segmented Tab Bar Header */}
            <box
              flexShrink={0}
              height={1}
              backgroundColor={isConfigFocused ? theme.bg.elevated : theme.bg.surface}
              paddingRight={1}
              flexDirection="row"
              justifyContent="space-between"
              alignItems="center"
            >
              <box flexDirection="row" alignItems="center" gap={1}>
                <box
                  flexShrink={0}
                  onMouseDown={() => switchTab("game")}
                >
                  <text selectable={false}>
                    <span
                      bg={activeTab === "game" ? theme.accent.gold : theme.bg.surface}
                      fg={activeTab === "game" ? theme.ink.inverse : theme.ink.muted}
                    >
                      {activeTab === "game" ? (
                        <strong>{` ${GLYPH.selected} 1 游戏 `}</strong>
                      ) : (
                        "   1 游戏 "
                      )}
                    </span>
                  </text>
                </box>
                <box
                  flexShrink={0}
                  onMouseDown={() => switchTab("tui")}
                >
                  <text selectable={false}>
                    <span
                      bg={activeTab === "tui" ? theme.accent.gold : theme.bg.surface}
                      fg={activeTab === "tui" ? theme.ink.inverse : theme.ink.muted}
                    >
                      {activeTab === "tui" ? (
                        <strong>{` ${GLYPH.selected} 2 TUI 设置 `}</strong>
                      ) : (
                        "   2 TUI 设置 "
                      )}
                    </span>
                  </text>
                </box>
              </box>
              <text selectable={false}>
                <span bg={theme.bg.canvas} fg={theme.ink.secondary}>
                  {activeTab === "game"
                    ? ` ${seatCount}人 · ${ruleLabel} `
                    : " Tab 切页 · 布局可拖拽 "}
                </span>
              </text>
            </box>

            <box
              flexDirection="column"
              paddingTop={1}
              paddingBottom={1}
              gap={0}
            >
              {activeTab === "game" ? (
                <>
                  {renderRow(
                    "preset",
                    "预设规则",
                    preset.name,
                    <text fg={theme.ink.muted}>{ruleLabel}</text>,
                  )}
                  {renderRow(
                    "mode",
                    "游玩模式",
                    GAME_MODE_LABELS[mode],
                    <text>
                      <span
                        bg={
                          mode === "god"
                            ? theme.accentTint.slateBlue
                            : mode === "god_human"
                              ? theme.accentTint.gold
                              : theme.accentTint.sage
                        }
                        fg={
                          mode === "god"
                            ? theme.accent.slateBlue
                            : mode === "god_human"
                              ? theme.accent.gold
                              : theme.accent.sage
                        }
                      >
                        {GAME_MODE_BADGES[mode]}
                      </span>
                    </text>,
                  )}
                  {isHumanMode(mode)
                    ? renderRow(
                        "humanSeat",
                        "玩家座位",
                        `${clampedHumanSeat} 号位`,
                        <text fg={theme.ink.muted}>{`1–${seatCount} 号`}</text>,
                      )
                    : null}
                  {renderRow(
                    "profile",
                    "AI 阵容",
                    selectedProfile.name,
                    <text>
                      <span
                        bg={
                          selectedProfile.mode === "ai"
                            ? theme.accentTint.plum
                            : theme.bg.surface
                        }
                        fg={
                          selectedProfile.mode === "ai"
                            ? theme.accent.plum
                            : theme.ink.muted
                        }
                      >
                        {selectedProfile.mode === "ai" ? " LLM " : " DEMO "}
                      </span>
                    </text>,
                  )}

                  {/* Profile Description Inset Note */}
                  <box
                    flexShrink={0}
                    marginLeft={2}
                    marginRight={2}
                    marginBottom={1}
                    paddingLeft={2}
                    paddingRight={2}
                    backgroundColor={theme.bg.thoughtTint}
                  >
                    <text fg={theme.ink.secondary}>{selectedProfile.description}</text>
                  </box>

                  {renderRow(
                    "saveReplay",
                    "保存回放",
                    saveReplay ? "开启" : "关闭",
                    <text fg={theme.ink.muted}>
                      {saveReplay ? "./replays/*.jsonl" : "仅内存"}
                    </text>,
                  )}
                </>
              ) : (
                <>
                  {renderRow(
                    "theme",
                    "主题配色",
                    theme.name,
                    <text>
                      <span fg={theme.accent.gold}>{`${GLYPH.swatch} `}</span>
                      <span fg={theme.accent.crimson}>{`${GLYPH.swatch} `}</span>
                      <span fg={theme.accent.sage}>{`${GLYPH.swatch} `}</span>
                      <span fg={theme.accent.slateBlue}>{`${GLYPH.swatch} `}</span>
                      <span fg={theme.accent.plum}>{`${GLYPH.swatch}  `}</span>
                      <span fg={theme.ink.muted}>{`${themeIndex}/${THEME_IDS.length}`}</span>
                    </text>,
                  )}
                  {renderRow(
                    "dayNightTheme",
                    "昼夜主题",
                    DAY_NIGHT_THEME_LABELS[dayNightTheme],
                    dayNightTheme === "off" ? (
                      <text fg={theme.ink.muted}>{"昼夜保持统一配色"}</text>
                    ) : (
                      <text>
                        <span
                          bg={dayPreview.bg.panel}
                          fg={dayPreview.ink.primary}
                        >
                          {` ${GLYPH.day} 昼 `}
                        </span>
                        <span>{" "}</span>
                        <span
                          bg={nightPreview.bg.panel}
                          fg={nightPreview.ink.primary}
                        >
                          {` ${GLYPH.night} 夜 `}
                        </span>
                      </text>
                    ),
                  )}
                  {renderRow(
                    "messageAlign",
                    "消息对齐",
                    MESSAGE_ALIGN_LABELS[messageAlign],
                    <text fg={theme.ink.muted}>{"靠左 · 居中 · 靠右"}</text>,
                  )}
                  {renderRow(
                    "messageWidth",
                    "消息宽度",
                    `${messageWidth} 字符`,
                    <text fg={theme.ink.muted}>
                      {`${MIN_MESSAGE_WIDTH}–${MAX_MESSAGE_WIDTH} · ±${MESSAGE_WIDTH_STEP}`}
                    </text>,
                  )}
                  {renderRow(
                    "scrollLines",
                    "滚动行数",
                    `${scrollLines} 行/次`,
                    <text fg={theme.ink.muted}>
                      {`${MIN_SCROLL_LINES}–${MAX_SCROLL_LINES} 行`}
                    </text>,
                  )}
                  {renderRow(
                    "sidebarPosition",
                    "侧边栏位置",
                    SIDEBAR_POSITION_LABELS[sidebarPosition],
                    <text fg={theme.ink.muted}>{"左侧 | 右侧"}</text>,
                  )}
                  {renderRow(
                    "sidebarWidth",
                    "侧边栏宽度",
                    `${sidebarWidth} 列`,
                    <text fg={theme.ink.muted}>
                      {`${MIN_SIDEBAR_WIDTH}–${MAX_SIDEBAR_WIDTH} · 对局可拖拽`}
                    </text>,
                  )}
                  {renderRow(
                    "sidebarSplitPercent",
                    "侧栏上下比",
                    `${sidebarSplitPercent}% / ${100 - sidebarSplitPercent}%`,
                    <text fg={theme.ink.muted}>{"座位/档案 · 可拖拽"}</text>,
                  )}
                  {renderRow(
                    "chatInputHeight",
                    "聊天框高度",
                    `${chatInputHeight} 行`,
                    <text fg={theme.ink.muted}>
                      {`${MIN_CHAT_INPUT_HEIGHT}–${MAX_CHAT_INPUT_HEIGHT} · 发言可拖拽`}
                    </text>,
                  )}
                  {renderRow(
                    "feedHeight",
                    "消息区高度",
                    feedHeight === 0 ? "自动占满" : `${feedHeight} 行`,
                    <text fg={theme.ink.muted}>{"0=自动 · 底边可拖拽"}</text>,
                  )}
                </>
              )}
            </box>
          </box>

          {/* Non-fatal Config Reload Warning Banner */}
          {configNotice?.level === "error" ? (
            <box
              flexShrink={0}
              flexDirection="column"
              backgroundColor={theme.accentTint.amber}
              border={["left"]}
              borderColor={theme.accent.amber}
              customBorderChars={THICK_RAIL_CHARS}
              paddingLeft={1}
              paddingRight={2}
            >
              <text>
                <span bg={theme.accent.amber} fg={theme.ink.inverse}>
                  <strong>{` ${GLYPH.warn} 配置热重载失败 `}</strong>
                </span>
                <span fg={theme.ink.primary}>{`  ${configNotice.message}`}</span>
              </text>
            </box>
          ) : null}

          {/* Floating Action Deck */}
          <box flexDirection="column" flexShrink={0} gap={1}>
            <box
              height={1}
              paddingRight={2}
              flexDirection="row"
              justifyContent="space-between"
              alignItems="center"
              backgroundColor={
                activeRow === "start" ? theme.accent.gold : theme.bg.dayTint
              }
              onMouseDown={launchGame}
            >
              <text
                selectable={false}
                fg={
                  activeRow === "start" ? theme.ink.inverse : theme.accent.gold
                }
              >
                <strong>
                  {activeRow === "start"
                    ? ` ${GLYPH.selected} 开始对局`
                    : `${GLYPH.bar} 开始对局`}
                </strong>
              </text>
              <text
                selectable={false}
                fg={
                  activeRow === "start" ? theme.ink.inverse : theme.ink.muted
                }
              >
                {activeRow === "start" ? "Enter 立即发牌" : "移至此处按 Enter"}
              </text>
            </box>

            {replays.length > 0 ? (
              <box
                height={1}
                paddingRight={2}
                flexDirection="row"
                justifyContent="space-between"
                alignItems="center"
                backgroundColor={
                  activeRow === "replay" ? theme.bg.elevated : theme.bg.panel
                }
                onMouseDown={() => {
                  if (replays[0]) onOpenReplay(replays[0].path);
                }}
              >
                <text selectable={false}>
                  <span
                    fg={
                      activeRow === "replay"
                        ? theme.accent.plum
                        : theme.ink.faint
                    }
                  >
                    {`${GLYPH.bar} `}
                  </span>
                  <span
                    fg={
                      activeRow === "replay"
                        ? theme.accent.plum
                        : theme.ink.secondary
                    }
                  >
                    {activeRow === "replay" ? (
                      <strong>{`${GLYPH.selected} 打开最近回放`}</strong>
                    ) : (
                      "打开最近回放"
                    )}
                  </span>
                </text>
                <text selectable={false}>
                  <span bg={theme.bg.surface} fg={theme.ink.secondary}>
                    {` ${replays[0]!.name} `}
                  </span>
                </text>
              </box>
            ) : null}
          </box>
        </box>
      </box>

      {/* Borderless Keycap Footer */}
      <KeycapFooter
        items={[
          { key: "Tab", label: "游戏/TUI" },
          { key: "↑↓", label: "选择" },
          { key: "←→", label: "切换" },
          { key: "c", label: "主题" },
          { key: "r", label: "重载" },
          { key: "Enter", label: "确认" },
          { key: "q", label: "退出" },
        ]}
        right={
          configNotice ? (
            <text>
              <span
                bg={
                  configNotice.level === "error"
                    ? theme.accentTint.amber
                    : theme.accentTint.sage
                }
                fg={
                  configNotice.level === "error"
                    ? theme.accent.amber
                    : theme.accent.sage
                }
              >
                <strong>
                  {configNotice.level === "error"
                    ? ` ${GLYPH.warn} ${configNotice.shortLabel} `
                    : ` ${GLYPH.reload} ${configNotice.shortLabel} `}
                </strong>
              </span>
            </text>
          ) : (
            <text fg={theme.ink.muted}>
              {profiles.length > 1
                ? `已配置 ${profiles.length - 1} 套模型阵容`
                : "配置 API Key 环境变量可启用真实模型"}
            </text>
          )
        }
      />
    </box>
  );
}
