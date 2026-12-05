import { PRESETS } from "@lupus/core";
import type { PresetId } from "@lupus/protocol";
import { useKeyboard } from "@opentui/react";
import { useState, type ReactNode } from "react";
import {
  listReplayFiles,
  MAX_MESSAGE_WIDTH,
  MAX_SCROLL_LINES,
  MESSAGE_WIDTH_STEP,
  MIN_MESSAGE_WIDTH,
  MIN_SCROLL_LINES,
  type GameLaunchConfig,
  type LineupProfile,
  type TuiSettings,
} from "../config.ts";
import { GLYPH, THEME_IDS, useTheme } from "../theme.ts";
import { KeycapFooter, PaneHeader } from "./ui.tsx";

interface LobbyProps {
  profiles: LineupProfile[];
  settings: TuiSettings;
  onUpdateSettings: (patch: Partial<TuiSettings>) => void;
  onStartGame: (config: GameLaunchConfig) => void;
  onOpenReplay: (filePath: string) => void;
  onQuit: () => void;
}

const PRESET_IDS: PresetId[] = ["6p-standard", "9p-standard"];

type MenuRow =
  | "preset"
  | "mode"
  | "humanSeat"
  | "profile"
  | "theme"
  | "messageWidth"
  | "scrollLines"
  | "saveReplay"
  | "start"
  | "replay";

export function Lobby({
  profiles,
  settings,
  onUpdateSettings,
  onStartGame,
  onOpenReplay,
  onQuit,
}: LobbyProps) {
  const { theme, themeId, cycleTheme } = useTheme();
  const [cursor, setCursor] = useState<number>(0);

  const {
    presetId,
    mode,
    humanSeat,
    humanName,
    profileId,
    saveReplay,
    messageWidth,
    scrollLines,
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

  const rows: MenuRow[] = [
    "preset",
    "mode",
    ...(mode === "human" ? (["humanSeat"] as const) : []),
    "profile",
    "theme",
    "messageWidth",
    "scrollLines",
    "saveReplay",
    "start",
    ...(replays.length > 0 ? (["replay"] as const) : []),
  ];

  const activeRow = rows[Math.min(cursor, rows.length - 1)] ?? "start";
  const isConfigFocused = activeRow !== "start" && activeRow !== "replay";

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
      case "mode":
        onUpdateSettings({ mode: mode === "spectator" ? "human" : "spectator" });
        break;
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
      case "theme":
        cycleTheme(dir);
        break;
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
      case "saveReplay":
        onUpdateSettings({ saveReplay: !saveReplay });
        break;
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
    if (key.name === "c") {
      cycleTheme(1);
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
        onStartGame({
          presetId,
          mode,
          humanSeat: clampedHumanSeat,
          humanName: humanName || "玩家",
          profileId: selectedProfile.id,
          saveReplay,
        });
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
      >
        <box flexDirection="row" alignItems="center">
          <text fg={selected ? theme.border.focus : theme.bg.panel}>
            {selected ? `${GLYPH.bar} ` : "  "}
          </text>
          <text fg={selected ? theme.ink.primary : theme.ink.muted} width={11}>
            {selected ? <strong>{label}</strong> : label}
          </text>
          <text>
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
        <box flexDirection="column" width="100%" maxWidth={70} gap={1}>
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
              {"全量上下文对话  ·  单工具行动约束  ·  纯 AI 观战与玩家下场"}
            </text>
          </box>

          {/* Floating Configuration Card (Borderless Tonal Slab) */}
          <box
            backgroundColor={theme.bg.panel}
            flexDirection="column"
            flexShrink={0}
          >
            <PaneHeader
              title="对局配置"
              focused={isConfigFocused}
              right={
                <text>
                  <span bg={theme.bg.canvas} fg={theme.ink.secondary}>
                    {` ${seatCount}人 · ${ruleLabel} `}
                  </span>
                </text>
              }
            />

            <box
              flexDirection="column"
              paddingTop={1}
              paddingBottom={1}
              gap={0}
            >
              {renderRow(
                "preset",
                "预设规则",
                preset.name,
                <text fg={theme.ink.muted}>{ruleLabel}</text>,
              )}
              {renderRow(
                "mode",
                "游玩模式",
                mode === "spectator"
                  ? "纯 AI 观战（上帝视角）"
                  : "玩家下场（沉浸视角）",
                <text>
                  <span
                    bg={
                      mode === "spectator"
                        ? theme.accentTint.slateBlue
                        : theme.accentTint.sage
                    }
                    fg={
                      mode === "spectator"
                        ? theme.accent.slateBlue
                        : theme.accent.sage
                    }
                  >
                    {mode === "spectator" ? " 观战 " : " 参战 "}
                  </span>
                </text>,
              )}
              {mode === "human"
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

              {/* Profile Description Inset Note (wraps cleanly, never truncates) */}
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
                "saveReplay",
                "保存回放",
                saveReplay ? "开启" : "关闭",
                <text fg={theme.ink.muted}>
                  {saveReplay ? "./replays/*.jsonl" : "仅内存"}
                </text>,
              )}
            </box>
          </box>

          {/* Floating Action Deck (Naturally separated by canvas gap, zero hairlines) */}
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
            >
              <text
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
              >
                <text>
                  <span
                    fg={
                      activeRow === "replay"
                        ? theme.accent.plum
                        : theme.ink.faint
                    }
                  >
                    {activeRow === "replay" ? `${GLYPH.bar} ` : `${GLYPH.bar} `}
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
                <text>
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
          { key: "↑↓", label: "选择" },
          { key: "←→", label: "切换" },
          { key: "c", label: "主题" },
          { key: "Enter", label: "确认" },
          { key: "q", label: "退出" },
        ]}
        right={
          <text fg={theme.ink.muted}>
            {profiles.length > 1
              ? `已配置 ${profiles.length - 1} 套模型阵容`
              : "配置 API Key 环境变量可启用真实模型"}
          </text>
        }
      />
    </box>
  );
}
