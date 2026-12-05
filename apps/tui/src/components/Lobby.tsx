import { PRESETS } from "@lupus/core";
import type { PresetId } from "@lupus/protocol";
import { useKeyboard } from "@opentui/react";
import { useState } from "react";
import {
  listReplayFiles,
  type GameLaunchConfig,
  type LineupProfile,
} from "../config.ts";
import { GLYPH, THEME_IDS, useTheme } from "../theme.ts";

interface LobbyProps {
  profiles: LineupProfile[];
  initialConfig: GameLaunchConfig;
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
  | "saveReplay"
  | "start"
  | "replay";

export function Lobby({
  profiles,
  initialConfig,
  onStartGame,
  onOpenReplay,
  onQuit,
}: LobbyProps) {
  const { theme, themeId, cycleTheme } = useTheme();
  const [presetId, setPresetId] = useState<PresetId>(initialConfig.presetId);
  const [mode, setMode] = useState<"spectator" | "human">(initialConfig.mode);
  const [humanSeat, setHumanSeat] = useState<number>(initialConfig.humanSeat);
  const [profileIndex, setProfileIndex] = useState<number>(() => {
    const idx = profiles.findIndex((p) => p.id === initialConfig.profileId);
    return idx >= 0 ? idx : 0;
  });
  const [saveReplay, setSaveReplay] = useState<boolean>(initialConfig.saveReplay);
  const [cursor, setCursor] = useState<number>(0);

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
    "saveReplay",
    "start",
    ...(replays.length > 0 ? (["replay"] as const) : []),
  ];

  const activeRow = rows[Math.min(cursor, rows.length - 1)] ?? "start";

  const cycleRow = (row: MenuRow, dir: -1 | 1) => {
    switch (row) {
      case "preset": {
        const idx = PRESET_IDS.indexOf(presetId);
        const next = PRESET_IDS[(idx + dir + PRESET_IDS.length) % PRESET_IDS.length]!;
        setPresetId(next);
        if (humanSeat > PRESETS[next].roles.length) {
          setHumanSeat(1);
        }
        break;
      }
      case "mode":
        setMode((m) => (m === "spectator" ? "human" : "spectator"));
        break;
      case "humanSeat":
        setHumanSeat((s) => ((s - 1 + dir + seatCount) % seatCount) + 1);
        break;
      case "profile":
        setProfileIndex((i) => (i + dir + profiles.length) % profiles.length);
        break;
      case "theme":
        cycleTheme(dir);
        break;
      case "saveReplay":
        setSaveReplay((v) => !v);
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
          humanName: initialConfig.humanName || "玩家",
          profileId: selectedProfile.id,
          saveReplay,
        });
      } else if (activeRow === "replay" && replays[0]) {
        onOpenReplay(replays[0].path);
      } else {
        cycleRow(activeRow, 1);
      }
    }
  });

  const renderRow = (row: MenuRow, label: string, value: string, hint?: string) => {
    const selected = activeRow === row;
    return (
      <box
        key={row}
        flexDirection="row"
        flexShrink={0}
        height={1}
        paddingLeft={1}
        paddingRight={1}
        backgroundColor={selected ? theme.bg.elevated : undefined}
      >
        <text fg={selected ? theme.border.focus : theme.bg.panel}>
          {selected ? `${GLYPH.bar} ` : "  "}
        </text>
        <text fg={selected ? theme.ink.primary : theme.ink.muted} width={12}>
          {label}
        </text>
        <text fg={selected ? theme.accent.gold : theme.ink.primary}>{value}</text>
        {hint ? <text fg={theme.ink.muted}>{`  ${hint}`}</text> : null}
      </box>
    );
  };

  const preset = PRESETS[presetId];

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={theme.bg.canvas}
    >
      {/* Centered Main Stage */}
      <box
        flexGrow={1}
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
        paddingLeft={2}
        paddingRight={2}
      >
        <box flexDirection="column" width="100%" maxWidth={68}>
          {/* Wordmark */}
          <box flexDirection="column" flexShrink={0} marginBottom={1} paddingLeft={1}>
            <text>
              <span fg={theme.accent.gold}>
                <strong>L U P U S</strong>
              </span>
              <span fg={theme.ink.muted}>{"   AI 狼人杀对局终端"}</span>
            </text>
            <text fg={theme.ink.faint}>
              全量上下文对话，单工具行动约束，支持纯 AI 观战与玩家下场
            </text>
          </box>

          {/* Config Surface */}
          <box
            backgroundColor={theme.bg.panel}
            border={["left"]}
            borderColor={theme.border.strong}
            paddingLeft={1}
            paddingRight={2}
            paddingTop={1}
            paddingBottom={1}
            flexDirection="column"
            flexShrink={0}
          >
            {renderRow(
              "preset",
              "预设规则",
              preset.name,
              preset.winCondition === "side_or_parity" ? "屠边或平票" : "屠边局",
            )}
            {renderRow(
              "mode",
              "游玩模式",
              mode === "spectator" ? "纯 AI 观战（上帝视角）" : "玩家下场（沉浸视角）",
            )}
            {mode === "human"
              ? renderRow(
                  "humanSeat",
                  "玩家座位",
                  `${clampedHumanSeat} 号位`,
                  `1–${seatCount}`,
                )
              : null}
            {renderRow("profile", "AI 阵容", selectedProfile.name)}
            <box flexShrink={0} height={1} paddingLeft={15}>
              <text fg={theme.ink.muted}>{selectedProfile.description}</text>
            </box>
            {renderRow(
              "theme",
              "主题配色",
              theme.name,
              `${themeIndex}/${THEME_IDS.length}`,
            )}
            {renderRow(
              "saveReplay",
              "保存回放",
              saveReplay ? "开启" : "关闭",
              saveReplay ? "./replays/*.jsonl" : "仅内存",
            )}

            {/* Actions */}
            <box
              marginTop={1}
              paddingTop={1}
              border={["top"]}
              borderColor={theme.border.subtle}
              flexShrink={0}
              flexDirection="column"
            >
              <box
                height={1}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={
                  activeRow === "start" ? theme.accent.gold : undefined
                }
              >
                <text
                  fg={
                    activeRow === "start" ? theme.ink.inverse : theme.accent.gold
                  }
                >
                  <strong>
                    {activeRow === "start" ? `${GLYPH.selected} 开始对局` : "  开始对局"}
                  </strong>
                </text>
              </box>

              {replays.length > 0 ? (
                <box
                  height={1}
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={
                    activeRow === "replay" ? theme.bg.elevated : undefined
                  }
                >
                  <text
                    fg={
                      activeRow === "replay"
                        ? theme.accent.plum
                        : theme.ink.secondary
                    }
                  >
                    {activeRow === "replay"
                      ? `${GLYPH.bar} 打开最近回放  ${replays[0]!.name}`
                      : `  打开最近回放  ${replays[0]!.name}`}
                  </text>
                </box>
              ) : null}
            </box>
          </box>
        </box>
      </box>

      {/* Bottom Keybind Strip */}
      <box
        flexShrink={0}
        height={2}
        backgroundColor={theme.bg.panel}
        border={["top"]}
        borderColor={theme.border.subtle}
        paddingLeft={2}
        paddingRight={2}
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
      >
        <text>
          <span fg={theme.ink.primary}>↑↓</span>
          <span fg={theme.ink.muted}> 选择   </span>
          <span fg={theme.ink.primary}>←→</span>
          <span fg={theme.ink.muted}> 切换   </span>
          <span fg={theme.ink.primary}>c</span>
          <span fg={theme.ink.muted}> 主题   </span>
          <span fg={theme.ink.primary}>Enter</span>
          <span fg={theme.ink.muted}> 确认   </span>
          <span fg={theme.ink.primary}>q</span>
          <span fg={theme.ink.muted}> 退出</span>
        </text>
        <text fg={theme.ink.muted}>
          {profiles.length > 1
            ? `已配置 ${profiles.length - 1} 套模型阵容`
            : "配置 API Key 环境变量可启用真实模型"}
        </text>
      </box>
    </box>
  );
}
