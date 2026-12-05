import { PRESETS } from "@lupus/core";
import type { PresetId } from "@lupus/protocol";
import { useKeyboard } from "@opentui/react";
import { useState } from "react";
import {
  listReplayFiles,
  type GameLaunchConfig,
  type LineupProfile,
} from "../config.ts";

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

  const rows: MenuRow[] = [
    "preset",
    "mode",
    ...(mode === "human" ? (["humanSeat"] as const) : []),
    "profile",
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
        backgroundColor={selected ? "#292e42" : undefined}
      >
        <text fg={selected ? "#7aa2f7" : "#565f89"}>{selected ? "▸ " : "  "}</text>
        <text fg={selected ? "#c0caf5" : "#a9b1d6"} width={12}>
          {label}
        </text>
        <text fg={selected ? "#e0af68" : "#7dcfff"}>{value}</text>
        {hint ? <text fg="#565f89">{` (${hint})`}</text> : null}
      </box>
    );
  };

  const preset = PRESETS[presetId];

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor="#1a1b26"
      paddingLeft={1}
      paddingRight={1}
    >
      <box
        border
        borderStyle="rounded"
        borderColor="#7aa2f7"
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="column"
      >
        <text fg="#7aa2f7">
          <strong>🐺 LUPUS</strong>
          <span fg="#a9b1d6"> — TUI-First AI Werewolf Arena</span>
        </text>
        <text fg="#565f89">
          全量 Append-Only 上下文 · 单工具约束 · 支持纯 AI 观战与玩家下场
        </text>
      </box>

      <box
        border
        borderColor="#414868"
        title="对局配置"
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
        flexDirection="column"
        flexGrow={1}
      >
        {renderRow(
          "preset",
          "预设规则",
          `${preset.name}`,
          preset.winCondition === "side_or_parity" ? "屠边/平票胜" : "屠边局",
        )}
        {renderRow(
          "mode",
          "游玩模式",
          mode === "spectator" ? "纯 AI 观战 (上帝视角)" : "玩家下场 (沉浸视角)",
        )}
        {mode === "human"
          ? renderRow(
              "humanSeat",
              "玩家座位",
              `${clampedHumanSeat} 号位`,
              `1~${seatCount}`,
            )
          : null}
        {renderRow("profile", "AI 阵容", selectedProfile.name)}
        <box flexShrink={0} height={1} paddingLeft={15}>
          <text fg="#565f89">{selectedProfile.description}</text>
        </box>
        {renderRow(
          "saveReplay",
          "录像保存",
          saveReplay ? "开启 (./replays/*.jsonl)" : "关闭 (仅内存)",
        )}

        <box marginTop={1} flexShrink={0} flexDirection="column">
          <box
            height={1}
            paddingLeft={1}
            paddingRight={1}
            backgroundColor={activeRow === "start" ? "#2e3c64" : undefined}
          >
            <text fg={activeRow === "start" ? "#9ece6a" : "#73daca"}>
              <strong>{activeRow === "start" ? "▸ [ 开始对局 ]" : "  [ 开始对局 ]"}</strong>
            </text>
          </box>

          {replays.length > 0 ? (
            <box
              height={1}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={activeRow === "replay" ? "#2e3c64" : undefined}
            >
              <text fg={activeRow === "replay" ? "#bb9af7" : "#a9b1d6"}>
                {activeRow === "replay"
                  ? `▸ [ 打开最近回放: ${replays[0]!.name} ]`
                  : `  [ 打开最近回放: ${replays[0]!.name} ]`}
              </text>
            </box>
          ) : null}
        </box>
      </box>

      <box
        border
        borderColor="#414868"
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="column"
      >
        <text fg="#a9b1d6">
          {`↑/↓ 选择 · ←/→ 切换 · Enter 确认 · q 退出  |  ${
            profiles.length > 1
              ? `已检测 ${profiles.length - 1} 个模型`
              : "配置 API Key 环境变量可启用真实模型"
          }`}
        </text>
      </box>
    </box>
  );
}
