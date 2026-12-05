import { basename, join } from "node:path";
import { PRESETS } from "@lupus/core";
import {
  isSpeechAction,
  type GodView,
  type PlayerView,
  type SeatId,
} from "@lupus/protocol";
import {
  AIConnectionError,
  AIPlayerController,
  GameRunner,
  HumanPlayerController,
  JsonlEventStore,
  MemoryEventStore,
  type HumanPromptRequest,
  type PlayerController,
} from "@lupus/runtime";
import { useKeyboard } from "@opentui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getReplayDir,
  type GameLaunchConfig,
  type LineupProfile,
} from "../config.ts";
import { createDemoBotController } from "../demo-bot.ts";
import {
  appendConnectionWarning,
  CAMP_LABELS,
  clearConnectionWarningsForSeat,
  PHASE_LABELS,
  type ConnectionWarningLogItem,
} from "../format.ts";
import { GLYPH, THICK_RAIL_CHARS, useTheme } from "../theme.ts";
import { EventFeed } from "./EventFeed.tsx";
import { HumanActionBar } from "./HumanActionBar.tsx";
import { InspectorPanel } from "./InspectorPanel.tsx";
import { SeatList } from "./SeatList.tsx";
import { KeycapFooter } from "./ui.tsx";

interface GameScreenProps {
  config: GameLaunchConfig;
  profile: LineupProfile;
  messageWidth: number;
  scrollLines: number;
  onExitToLobby: () => void;
}

type FocusPane = "seats" | "feed" | "inspector";

export function GameScreen({
  config,
  profile,
  messageWidth,
  scrollLines,
  onExitToLobby,
}: GameScreenProps) {
  const { theme, cycleTheme } = useTheme();
  const runnerRef = useRef<GameRunner | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [godView, setGodView] = useState<GodView | null>(null);
  const [playerView, setPlayerView] = useState<PlayerView | null>(null);
  const [awaitingSeats, setAwaitingSeats] = useState<Set<SeatId>>(new Set());
  const [liveThoughts, setLiveThoughts] = useState<Record<number, string>>({});
  const [humanPrompt, setHumanPrompt] = useState<HumanPromptRequest | null>(null);
  const [selectedSeat, setSelectedSeat] = useState<SeatId>(
    config.mode === "human" ? config.humanSeat : 1,
  );
  const [focusPane, setFocusPane] = useState<FocusPane>("feed");
  const [paused, setPaused] = useState(false);
  const [showThoughts, setShowThoughts] = useState(true);
  const [showDetails, setShowDetails] = useState(false);
  const [connectionWarnings, setConnectionWarnings] = useState<
    ConnectionWarningLogItem[]
  >([]);
  const [stoppedState, setStoppedState] = useState<{
    reason: string;
    isConnectionStop: boolean;
  } | null>(null);
  const [replayPath, setReplayPath] = useState<string | null>(null);

  useEffect(() => {
    setConnectionWarnings([]);
    setStoppedState(null);
    setPaused(false);
    setAwaitingSeats(new Set());
    setLiveThoughts({});
    setHumanPrompt(null);

    const preset = PRESETS[config.presetId];
    const abortController = new AbortController();
    abortRef.current = abortController;

    const controllers: PlayerController[] = [];
    const models = profile.models ?? [];

    for (let seat = 1; seat <= preset.roles.length; seat++) {
      if (config.mode === "human" && seat === config.humanSeat) {
        controllers.push(
          new HumanPlayerController({
            seat,
            label: config.humanName || "玩家",
            onPrompt: (req) => {
              setHumanPrompt({
                ...req,
                submit: (decision) => {
                  const res = req.submit(decision);
                  if (res.ok) {
                    const staysInTurn =
                      isSpeechAction(decision.action) &&
                      decision.action.done === false;
                    if (!staysInTurn) {
                      setHumanPrompt(null);
                    }
                  }
                  return res;
                },
              });
            },
          }),
        );
      } else if (profile.mode === "ai" && models.length > 0) {
        const spec = models[(seat - 1) % models.length]!;
        controllers.push(
          new AIPlayerController({
            seat,
            label: spec.label,
            modelConfig: spec.modelConfig,
            persona: spec.persona,
            maxRetries: spec.maxRetries,
          }),
        );
      } else {
        controllers.push(createDemoBotController(seat, `Demo-${seat}`, 420));
      }
    }

    const gameId = `lupus-${Date.now().toString(36)}`;
    const filePath = config.saveReplay
      ? join(getReplayDir(), `${gameId}.jsonl`)
      : null;
    setReplayPath(filePath);

    const store = filePath
      ? new JsonlEventStore({ filePath })
      : new MemoryEventStore();

    const runner = new GameRunner({
      game: {
        gameId,
        presetId: config.presetId,
        seed: config.seed,
      },
      controllers,
      store,
      speechIntervalMs: 1500,
    });
    runnerRef.current = runner;

    const syncViews = () => {
      setGodView(runner.getGodView());
      if (config.mode === "human") {
        setPlayerView(runner.getPlayerView(config.humanSeat));
      }
    };

    const handleStopped = (reason: string, isConnectionStop: boolean) => {
      setStoppedState({ reason, isConnectionStop });
      setConnectionWarnings([]);
      setAwaitingSeats(new Set());
      setHumanPrompt(null);
      setLiveThoughts({});
      setPaused(false);
      syncViews();
    };

    syncViews();

    const unsubscribe = runner.subscribe((rtEvent) => {
      switch (rtEvent.type) {
        case "awaiting_action": {
          const seats = new Set(rtEvent.pending.actions.map((a) => a.seat));
          setAwaitingSeats(seats);
          setHumanPrompt((cur) => (cur && !seats.has(cur.seat) ? null : cur));
          setLiveThoughts((prev) => {
            const next = { ...prev };
            for (const s of seats) next[s] = "";
            return next;
          });
          if (config.mode === "spectator" && rtEvent.pending.actions.length === 1) {
            setSelectedSeat(rtEvent.pending.actions[0]!.seat);
          }
          break;
        }
        case "thought_delta": {
          setLiveThoughts((prev) => ({
            ...prev,
            [rtEvent.seat]: (prev[rtEvent.seat] ?? "") + rtEvent.delta,
          }));
          break;
        }
        case "connection_warning": {
          setConnectionWarnings((prev) =>
            appendConnectionWarning(prev, rtEvent.warning),
          );
          setLiveThoughts((prev) => {
            if (!(rtEvent.warning.seat in prev)) return prev;
            const next = { ...prev };
            next[rtEvent.warning.seat] = "";
            return next;
          });
          break;
        }
        case "connection_ok": {
          setConnectionWarnings((prev) =>
            clearConnectionWarningsForSeat(prev, rtEvent.info.seat),
          );
          break;
        }
        case "game_stopped": {
          handleStopped(
            rtEvent.reason,
            rtEvent.code === "AI_CONNECTION_EXHAUSTED",
          );
          break;
        }
        case "game_event": {
          if (rtEvent.event.type === "player_thought") {
            const s = rtEvent.event.seat;
            setLiveThoughts((prev) => {
              const next = { ...prev };
              delete next[s];
              return next;
            });
          }
          syncViews();
          break;
        }
        case "state_updated": {
          setAwaitingSeats(new Set());
          syncViews();
          break;
        }
      }
    });

    runner
      .run({ abortSignal: abortController.signal })
      .then(() => {
        syncViews();
      })
      .catch((err) => {
        if (!abortController.signal.aborted) {
          handleStopped(
            err instanceof Error ? err.message : String(err),
            err instanceof AIConnectionError,
          );
        }
      });

    return () => {
      unsubscribe();
      abortController.abort();
      runnerRef.current = null;
    };
  }, [config, profile]);

  const isGameOver = godView?.phase === "GameOver";
  const isStopped = stoppedState !== null;
  const hasConnectionWarning = !isStopped && connectionWarnings.length > 0;
  const warningSeats = useMemo(
    () => new Set(connectionWarnings.map((w) => w.seat)),
    [connectionWarnings],
  );
  const useGodPerspective = config.mode === "spectator" || isGameOver;
  const seatCount = godView?.seats.length ?? PRESETS[config.presetId].roles.length;

  useKeyboard((key) => {
    const isHumanTextActive =
      humanPrompt?.view.pendingAction?.tool === "day_speak" ||
      humanPrompt?.view.pendingAction?.tool === "last_words" ||
      humanPrompt?.view.pendingAction?.tool === "wolf_chat";

    if (key.name === "escape") {
      abortRef.current?.abort();
      onExitToLobby();
      return;
    }

    if (isHumanTextActive) return;

    if (key.name === "q") {
      abortRef.current?.abort();
      onExitToLobby();
      return;
    }

    if (key.name === "tab") {
      setFocusPane((p) =>
        p === "seats" ? "feed" : p === "feed" ? "inspector" : "seats",
      );
      return;
    }

    if (key.name === "c" && !humanPrompt) {
      cycleTheme(1);
      return;
    }

    if (key.name === "t" && !humanPrompt) {
      setShowThoughts((v) => !v);
      return;
    }

    if (key.name === "d" && !humanPrompt) {
      setShowDetails((v) => !v);
      return;
    }

    if (key.name === "space" && !humanPrompt && !isGameOver && !isStopped) {
      const runner = runnerRef.current;
      if (!runner) return;
      if (runner.isPaused) {
        runner.resume();
        setPaused(false);
      } else {
        runner.pause();
        setPaused(true);
      }
      return;
    }

    if (focusPane === "seats") {
      if (key.name === "up" || key.name === "k") {
        setSelectedSeat((s) => ((s - 2 + seatCount) % seatCount) + 1);
        return;
      }
      if (key.name === "down" || key.name === "j") {
        setSelectedSeat((s) => (s % seatCount) + 1);
        return;
      }
    }

    if (!humanPrompt && key.name && /^[1-9]$/.test(key.name)) {
      const num = Number(key.name);
      if (num >= 1 && num <= seatCount) {
        setSelectedSeat(num);
      }
    }
  });

  const displayDay = useGodPerspective ? godView?.day ?? 0 : playerView?.day ?? 0;
  const displayPhase = useGodPerspective
    ? godView?.phase ?? "Setup"
    : playerView?.phase ?? "Setup";
  const displayEvents = useGodPerspective
    ? godView?.events ?? []
    : playerView?.events ?? [];
  const displaySeats = useGodPerspective
    ? godView?.seats ?? []
    : playerView?.seats ?? [];

  const selectedGodSeat = godView?.seats.find((s) => s.seat === selectedSeat);
  const isNightPhase = displayPhase.startsWith("Night");

  const winnerIsWolves = godView?.winner === "werewolves";
  const statusText = isStopped
    ? `${GLYPH.warn} 已停止`
    : isGameOver
      ? `${GLYPH.diamond} ${godView?.winner ? CAMP_LABELS[godView.winner] : "结束"}胜`
      : hasConnectionWarning
        ? `${GLYPH.warn} 连接异常`
        : paused
          ? `${GLYPH.pause} 已暂停`
          : humanPrompt
            ? `${GLYPH.target} 等待操作`
            : `${GLYPH.alive} 进行中`;

  const statusColor = isStopped
    ? theme.accent.crimson
    : isGameOver
      ? winnerIsWolves
        ? theme.accent.crimson
        : theme.accent.sage
      : hasConnectionWarning
        ? theme.accent.amber
        : paused
          ? theme.accent.gold
          : humanPrompt
            ? theme.accent.amber
            : theme.accent.sage;

  const statusBg = isStopped
    ? theme.accentTint.crimson
    : isGameOver
      ? winnerIsWolves
        ? theme.accentTint.crimson
        : theme.accentTint.sage
      : hasConnectionWarning
        ? theme.accentTint.amber
        : paused
          ? theme.accentTint.gold
          : humanPrompt
            ? theme.accentTint.amber
            : theme.accentTint.sage;

  const visibleConnectionWarnings = connectionWarnings.slice(-5);
  const hiddenWarningCount = Math.max(
    0,
    connectionWarnings.length - visibleConnectionWarnings.length,
  );

  const phaseBg = isGameOver
    ? winnerIsWolves
      ? theme.bg.errorTint
      : theme.bg.successTint
    : isNightPhase
      ? theme.bg.nightTint
      : theme.bg.dayTint;

  const phaseColor = isGameOver
    ? winnerIsWolves
      ? theme.accent.crimson
      : theme.accent.sage
    : isNightPhase
      ? theme.accent.slateBlue
      : theme.accent.gold;

  const phaseGlyph = isGameOver
    ? GLYPH.diamond
    : isNightPhase
      ? GLYPH.night
      : GLYPH.day;

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={theme.bg.canvas}
    >
      {/* Borderless Top Chrome Strip */}
      <box
        flexShrink={0}
        height={1}
        backgroundColor={theme.bg.panel}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
      >
        <text>
          <span bg={theme.accent.gold} fg={theme.ink.inverse}>
            <strong>{" LUPUS "}</strong>
          </span>
          <span fg={theme.ink.secondary}>{`  ${PRESETS[config.presetId].name}  `}</span>
          <span bg={phaseBg} fg={phaseColor}>
            <strong>{` ${phaseGlyph} 第 ${displayDay} 天 · ${PHASE_LABELS[displayPhase]} `}</strong>
          </span>
        </text>
        <text>
          <span fg={theme.ink.secondary}>
            {config.mode === "spectator"
              ? "上帝观战"
              : isGameOver
                ? `玩家 ${config.humanSeat}号（复盘）`
                : `玩家 ${config.humanSeat}号`}
          </span>
          <span>{"  "}</span>
          <span bg={statusBg} fg={statusColor}>
            <strong>{` ${statusText} `}</strong>
          </span>
        </text>
      </box>

      {/* Main 2-Column Floating Stage (separated by canvas gutters, zero hairlines) */}
      <box
        flexDirection="row"
        flexGrow={1}
        width="100%"
        backgroundColor={theme.bg.canvas}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
        paddingBottom={1}
        gap={1}
      >
        {/* Left Sidebar Column: Floating SeatList + Floating InspectorPanel */}
        <box width={34} flexShrink={0} flexDirection="column" gap={1}>
          <SeatList
            seats={displaySeats}
            selectedSeat={selectedSeat}
            awaitingSeats={awaitingSeats}
            warningSeats={warningSeats}
            humanSeat={config.mode === "human" ? config.humanSeat : undefined}
            humanRole={playerView?.self.role}
            wolfTeammates={playerView?.self.wolfTeammates}
            focused={focusPane === "seats"}
            onSelectSeat={(seat) => setSelectedSeat(seat)}
            onFocus={() => setFocusPane("seats")}
          />

          <InspectorPanel
            mode={useGodPerspective ? "god" : "player"}
            selectedSeat={selectedSeat}
            godSeat={selectedGodSeat}
            playerSelf={playerView?.self}
            events={displayEvents}
            liveThought={useGodPerspective ? liveThoughts[selectedSeat] : undefined}
            scrollLines={scrollLines}
            focused={focusPane === "inspector"}
            onFocus={() => setFocusPane("inspector")}
          />
        </box>

        {/* Main Feed Column: Floating EventFeed + Optional Error / Human Dock */}
        <box flexGrow={1} flexDirection="column" gap={1}>
          <EventFeed
            events={displayEvents}
            seats={displaySeats}
            liveThoughts={useGodPerspective ? liveThoughts : undefined}
            showThoughts={showThoughts}
            showDetails={showDetails}
            messageWidth={messageWidth}
            scrollLines={scrollLines}
            focused={focusPane === "feed"}
            title={useGodPerspective ? "上帝视角" : "对局记录"}
            onFocus={() => setFocusPane("feed")}
          />

          {/* Floating Connection Warning Log (visible by default on connection issues, auto-hidden once recovered) */}
          {hasConnectionWarning ? (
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
                  <strong>{` ${GLYPH.warn} 连接警告 `}</strong>
                </span>
                <span fg={theme.ink.secondary}>
                  {"  检测到模型连接异常，正在自动重试（连接正常后自动隐藏，超出重试次数将自动停止对局）"}
                </span>
              </text>
              {hiddenWarningCount > 0 ? (
                <text fg={theme.ink.muted}>
                  {`… 已省略更早的 ${hiddenWarningCount} 条连接警告`}
                </text>
              ) : null}
              {visibleConnectionWarnings.map((w) => (
                <text key={w.id}>
                  <span fg={theme.ink.muted}>{`[${w.time}] `}</span>
                  <span fg={theme.accent.amber}>
                    <strong>{`${w.seat}号(${w.model}) `}</strong>
                  </span>
                  <span fg={theme.ink.secondary}>
                    {w.willRetry
                      ? `第 ${w.attempt}/${w.maxAttempts} 次失败（准备第 ${w.attempt}/${w.maxRetries} 次重试）：`
                      : `第 ${w.attempt}/${w.maxAttempts} 次失败（已超出重试次数）：`}
                  </span>
                  <span fg={theme.ink.primary}>{w.error}</span>
                </text>
              ))}
            </box>
          ) : null}

          {/* Floating Error / Auto-Stop Callout scoped to main column */}
          {stoppedState ? (
            <box
              flexShrink={0}
              flexDirection="column"
              backgroundColor={theme.bg.errorTint}
              border={["left"]}
              borderColor={theme.accent.crimson}
              customBorderChars={THICK_RAIL_CHARS}
              paddingLeft={1}
              paddingRight={2}
            >
              <text>
                <span bg={theme.accent.crimson} fg={theme.ink.inverse}>
                  <strong>
                    {` ${GLYPH.warn} ${
                      stoppedState.isConnectionStop ? "对局已自动停止" : "运行错误"
                    } `}
                  </strong>
                </span>
                <span fg={theme.ink.primary}>{`  ${stoppedState.reason}`}</span>
              </text>
              <text fg={theme.ink.secondary}>{"按 q 或 Esc 返回大厅。"}</text>
            </box>
          ) : null}

          {/* Floating Human Action Dock strictly confined to main column */}
          {humanPrompt ? <HumanActionBar request={humanPrompt} /> : null}
        </box>
      </box>

      {/* Borderless Keycap Footer */}
      <KeycapFooter
        items={[
          { key: "Tab", label: "切面板" },
          { key: "↑↓", label: "滚动/选座" },
          { key: "1-9", label: "快选" },
          { key: "Space", label: "暂停" },
          { key: "t", label: "独白" },
          { key: "d", label: "明细" },
          { key: "c", label: "主题" },
          { key: "q", label: "返回" },
        ]}
        right={
          <text>
            <span fg={theme.accent.gold}>{`${GLYPH.swatch} `}</span>
            <span fg={theme.ink.secondary}>{theme.name}</span>
            {replayPath ? (
              <span fg={theme.ink.faint}>{`  ${basename(replayPath)}`}</span>
            ) : null}
          </text>
        }
      />
    </box>
  );
}
