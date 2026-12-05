import { basename, join } from "node:path";
import { PRESETS } from "@lupus/core";
import {
  isSpeechAction,
  type GodView,
  type PendingStep,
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
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CHAT_INPUT_HEIGHT,
  DEFAULT_FEED_HEIGHT,
  DEFAULT_MESSAGE_ALIGN,
  DEFAULT_SIDEBAR_POSITION,
  DEFAULT_SIDEBAR_SPLIT_PERCENT,
  DEFAULT_SIDEBAR_WIDTH,
  getReplayDir,
  isHumanMode,
  MIN_FEED_HEIGHT,
  type GameLaunchConfig,
  type LineupProfile,
  type MessageAlign,
  type SidebarPosition,
  type TuiSettings,
} from "../config.ts";
import type { ConfigNotice } from "../config-watcher.ts";
import { createDemoBotController } from "../demo-bot.ts";
import {
  appendConnectionWarning,
  CAMP_LABELS,
  clearConnectionWarningsForSeat,
  formatElapsedSeconds,
  formatRunningActivity,
  PHASE_LABELS,
  SPINNER_FRAMES,
  type ConnectionWarningLogItem,
} from "../format.ts";
import {
  DAY_NIGHT_THEME_LABELS,
  GLYPH,
  PhaseThemeProvider,
  resolvePhaseTone,
  THICK_RAIL_CHARS,
  usePhaseTheme,
  useTheme,
} from "../theme.ts";
import { EventFeed } from "./EventFeed.tsx";
import { HumanActionBar } from "./HumanActionBar.tsx";
import { InspectorPanel } from "./InspectorPanel.tsx";
import { SeatList } from "./SeatList.tsx";
import {
  clampChatInputHeight,
  clampFeedHeight,
  clampSidebarWidth,
  computeSidebarPaneHeights,
  computeSidebarSplitPercentFromHeight,
  computeVerticalDragWidth,
  KeycapFooter,
  ResizeHandle,
} from "./ui.tsx";

interface GameScreenProps {
  config: GameLaunchConfig;
  profile: LineupProfile;
  configNotice?: ConfigNotice | null;
  onReloadConfig?: () => void;
  messageWidth: number;
  messageAlign?: MessageAlign;
  scrollLines: number;
  sidebarPosition?: SidebarPosition;
  sidebarWidth?: number;
  sidebarSplitPercent?: number;
  chatInputHeight?: number;
  feedHeight?: number;
  onUpdateSettings?: (patch: Partial<TuiSettings>) => void;
  onExitToLobby: () => void;
}

type FocusPane = "seats" | "feed" | "inspector";

export function GameScreen({
  config,
  profile,
  configNotice,
  onReloadConfig,
  messageWidth,
  messageAlign = DEFAULT_MESSAGE_ALIGN,
  scrollLines,
  sidebarPosition = DEFAULT_SIDEBAR_POSITION,
  sidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  sidebarSplitPercent = DEFAULT_SIDEBAR_SPLIT_PERCENT,
  chatInputHeight = DEFAULT_CHAT_INPUT_HEIGHT,
  feedHeight = DEFAULT_FEED_HEIGHT,
  onUpdateSettings,
  onExitToLobby,
}: GameScreenProps) {
  const { cycleTheme, dayNightMode, cycleDayNightMode } = useTheme();
  const { width: termWidth, height: termHeight } = useTerminalDimensions();
  const runnerRef = useRef<GameRunner | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const profileRef = useRef<LineupProfile>(profile);
  profileRef.current = profile;
  const aiControllersRef = useRef<AIPlayerController[]>([]);

  const [liveSidebarWidth, setLiveSidebarWidth] = useState(sidebarWidth);
  const [liveSplitPercent, setLiveSplitPercent] = useState(sidebarSplitPercent);
  const [liveChatInputHeight, setLiveChatInputHeight] = useState(chatInputHeight);
  const [liveFeedHeight, setLiveFeedHeight] = useState(feedHeight);

  useEffect(() => {
    setLiveSidebarWidth(sidebarWidth);
  }, [sidebarWidth]);
  useEffect(() => {
    setLiveSplitPercent(sidebarSplitPercent);
  }, [sidebarSplitPercent]);
  useEffect(() => {
    setLiveChatInputHeight(chatInputHeight);
  }, [chatInputHeight]);
  useEffect(() => {
    setLiveFeedHeight(feedHeight);
  }, [feedHeight]);

  const widthDragStartRef = useRef(sidebarWidth);
  const splitDragStartRef = useRef(12);
  const chatDragStartRef = useRef(chatInputHeight);
  const feedDragStartRef = useRef(20);

  const isHumanPlayer = isHumanMode(config.mode);

  const [godView, setGodView] = useState<GodView | null>(null);
  const [playerView, setPlayerView] = useState<PlayerView | null>(null);
  const [pendingStep, setPendingStep] = useState<PendingStep | null>(null);
  const [stepStartedAt, setStepStartedAt] = useState<number>(() => Date.now());
  const [spinnerTick, setSpinnerTick] = useState(0);
  const [liveThoughts, setLiveThoughts] = useState<Record<number, string>>({});
  const [humanPrompt, setHumanPrompt] = useState<HumanPromptRequest | null>(null);
  const [selectedSeat, setSelectedSeat] = useState<SeatId>(
    isHumanPlayer ? config.humanSeat : 1,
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
    setPendingStep(null);
    setStepStartedAt(Date.now());
    setSpinnerTick(0);
    setLiveThoughts({});
    setHumanPrompt(null);

    const preset = PRESETS[config.presetId];
    const abortController = new AbortController();
    abortRef.current = abortController;

    const initialProfile = profileRef.current;
    const controllers: PlayerController[] = [];
    const aiControllers: AIPlayerController[] = [];
    const models = initialProfile.models ?? [];

    for (let seat = 1; seat <= preset.roles.length; seat++) {
      if (isHumanMode(config.mode) && seat === config.humanSeat) {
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
      } else if (initialProfile.mode === "ai" && models.length > 0) {
        const spec = models[(seat - 1) % models.length]!;
        const aiController = new AIPlayerController({
          seat,
          label: spec.label,
          modelConfig: spec.modelConfig,
          persona: spec.persona,
          maxRetries: spec.maxRetries,
        });
        aiControllers.push(aiController);
        controllers.push(aiController);
      } else {
        controllers.push(createDemoBotController(seat, `Demo-${seat}`, 420));
      }
    }
    aiControllersRef.current = aiControllers;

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
      if (isHumanMode(config.mode)) {
        setPlayerView(runner.getPlayerView(config.humanSeat));
      }
    };

    const handleStopped = (reason: string, isConnectionStop: boolean) => {
      setStoppedState({ reason, isConnectionStop });
      setConnectionWarnings([]);
      setPendingStep(null);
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
          setPendingStep(rtEvent.pending);
          setStepStartedAt(Date.now());
          setHumanPrompt((cur) => (cur && !seats.has(cur.seat) ? null : cur));
          setLiveThoughts((prev) => {
            const next = { ...prev };
            for (const s of seats) next[s] = "";
            return next;
          });
          if (config.mode === "god" && rtEvent.pending.actions.length === 1) {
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
          setPendingStep(null);
          setStepStartedAt(Date.now());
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
      aiControllersRef.current = [];
    };
  }, [config]);

  // Hot-reload active AI controllers when profiles.json / .env updates mid-game (without restarting the game)
  useEffect(() => {
    const aiControllers = aiControllersRef.current;
    if (aiControllers.length === 0) return;
    if (profile.mode !== "ai" || !profile.models || profile.models.length === 0) {
      return;
    }
    for (const controller of aiControllers) {
      const spec = profile.models[(controller.seat - 1) % profile.models.length]!;
      controller.updateConfig({
        modelConfig: spec.modelConfig,
        persona: spec.persona,
        maxRetries: spec.maxRetries,
      });
    }
  }, [profile]);

  const isGameOver = godView?.phase === "GameOver";
  const isStopped = stoppedState !== null;
  const isActivelyRunning = !isStopped && !isGameOver && !paused && !humanPrompt;
  const hasConnectionWarning = !isStopped && connectionWarnings.length > 0;

  useEffect(() => {
    if (!isActivelyRunning) return;
    const timer = setInterval(() => {
      setSpinnerTick((t) => t + 1);
    }, 120);
    return () => clearInterval(timer);
  }, [isActivelyRunning]);
  const warningSeats = useMemo(
    () => new Set(connectionWarnings.map((w) => w.seat)),
    [connectionWarnings],
  );
  const useGodPerspective =
    config.mode === "god" || config.mode === "god_human" || isGameOver;
  const isDeadSpectator =
    !useGodPerspective && Boolean(playerView?.deadSpectator);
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

    if (key.name === "n" && !humanPrompt) {
      cycleDayNightMode(1);
      return;
    }

    if (key.name === "r" && !humanPrompt && onReloadConfig) {
      onReloadConfig();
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
        setStepStartedAt(Date.now());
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

  const selectedPlayerSeat = playerView?.seats.find(
    (s) => s.seat === selectedSeat,
  );
  const selectedGodSeat = useGodPerspective
    ? godView?.seats.find((s) => s.seat === selectedSeat)
    : selectedPlayerSeat && "role" in selectedPlayerSeat
      ? selectedPlayerSeat
      : undefined;
  const phaseTone = resolvePhaseTone(displayPhase);
  const theme = usePhaseTheme(phaseTone);
  const isNightPhase = phaseTone === "night";

  const spinnerFrame = SPINNER_FRAMES[spinnerTick % SPINNER_FRAMES.length]!;
  const elapsedText = formatElapsedSeconds(Date.now() - stepStartedAt);
  const activitySummary = useMemo(
    () =>
      formatRunningActivity({
        pendingStep,
        displayPhase,
        useGodPerspective: useGodPerspective || isDeadSpectator,
        seats: displaySeats,
      }),
    [pendingStep, displayPhase, useGodPerspective, isDeadSpectator, displaySeats],
  );
  const visibleAwaitingSeats = useMemo(() => {
    const next = new Set<SeatId>(activitySummary.visibleSeats);
    if (humanPrompt) next.add(humanPrompt.seat);
    return next;
  }, [activitySummary.visibleSeats, humanPrompt]);
  const runningActivity = isActivelyRunning
    ? {
        spinner: spinnerFrame,
        badge: activitySummary.badge,
        detail: activitySummary.detail,
        elapsed: elapsedText,
        isRetrying: hasConnectionWarning,
      }
    : null;

  const winnerIsWolves = godView?.winner === "werewolves";
  const statusText = isStopped
    ? `${GLYPH.warn} 已停止`
    : isGameOver
      ? `${GLYPH.diamond} ${godView?.winner ? CAMP_LABELS[godView.winner] : "结束"}胜`
      : hasConnectionWarning
        ? `${spinnerFrame} 连接重试中 · ${elapsedText}`
        : paused
          ? `${GLYPH.pause} 已暂停`
          : humanPrompt
            ? `${GLYPH.target} 等待操作`
            : `${spinnerFrame} 运行中 · ${elapsedText}`;

  const statusColor = isStopped
    ? theme.accent.crimson
    : isGameOver
      ? winnerIsWolves
        ? theme.accent.crimson
        : theme.accent.sage
      : hasConnectionWarning
        ? theme.ink.inverse
        : paused
          ? theme.accent.gold
          : humanPrompt
            ? theme.accent.amber
            : theme.ink.inverse;

  const statusBg = isStopped
    ? theme.accentTint.crimson
    : isGameOver
      ? winnerIsWolves
        ? theme.accentTint.crimson
        : theme.accentTint.sage
      : hasConnectionWarning
        ? theme.accent.amber
        : paused
          ? theme.accentTint.gold
          : humanPrompt
            ? theme.accentTint.amber
            : theme.accent.sage;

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

  const stageInnerWidth = Math.max(40, termWidth - 2);
  const stageInnerHeight = Math.max(12, termHeight - 3);
  const sidebarContentHeight = Math.max(10, stageInnerHeight - 1);
  const effectiveSidebarWidth = clampSidebarWidth(liveSidebarWidth, stageInnerWidth);
  const { seatHeight } = computeSidebarPaneHeights(
    sidebarContentHeight,
    liveSplitPercent,
  );
  const effectiveChatInputHeight = clampChatInputHeight(
    liveChatInputHeight,
    stageInnerHeight,
  );
  const maxFeedRows = Math.max(MIN_FEED_HEIGHT, stageInnerHeight - 1);
  const effectiveFeedHeight =
    liveFeedHeight > 0 ? clampFeedHeight(liveFeedHeight, maxFeedRows) : 0;

  const hasConfigError = configNotice?.level === "error";
  const hasBottomCallout = hasConnectionWarning || stoppedState !== null || hasConfigError;

  const sidebarColumn = (
    <box
      width={effectiveSidebarWidth}
      flexShrink={0}
      flexDirection="column"
      paddingBottom={1}
    >
      <SeatList
        seats={displaySeats}
        selectedSeat={selectedSeat}
        awaitingSeats={visibleAwaitingSeats}
        warningSeats={warningSeats}
        spinnerFrame={isActivelyRunning ? spinnerFrame : undefined}
        humanSeat={isHumanPlayer ? config.humanSeat : undefined}
        humanRole={playerView?.self.role}
        wolfTeammates={playerView?.self.wolfTeammates}
        height={seatHeight}
        sidebarWidth={effectiveSidebarWidth}
        focused={focusPane === "seats"}
        onSelectSeat={(seat) => setSelectedSeat(seat)}
        onFocus={() => setFocusPane("seats")}
      />

      <ResizeHandle
        orientation="horizontal"
        dragLabel={`座位 ${liveSplitPercent}% / 档案 ${100 - liveSplitPercent}%`}
        onDragStart={() => {
          splitDragStartRef.current = seatHeight;
        }}
        onDragMove={(_, { dy }) => {
          const nextPct = computeSidebarSplitPercentFromHeight(
            splitDragStartRef.current + dy,
            sidebarContentHeight,
          );
          setLiveSplitPercent(nextPct);
        }}
        onDragEnd={(_, { dy }) => {
          const nextPct = computeSidebarSplitPercentFromHeight(
            splitDragStartRef.current + dy,
            sidebarContentHeight,
          );
          setLiveSplitPercent(nextPct);
          onUpdateSettings?.({ sidebarSplitPercent: nextPct });
        }}
      />

      <InspectorPanel
        mode={
          useGodPerspective
            ? "god"
            : isDeadSpectator
              ? "dead_spectator"
              : "player"
        }
        selectedSeat={selectedSeat}
        godSeat={selectedGodSeat}
        playerSelf={playerView?.self}
        events={displayEvents}
        liveThought={useGodPerspective ? liveThoughts[selectedSeat] : undefined}
        spinnerFrame={isActivelyRunning ? spinnerFrame : undefined}
        scrollLines={scrollLines}
        focused={focusPane === "inspector"}
        onFocus={() => setFocusPane("inspector")}
      />
    </box>
  );

  const verticalHandle = (
    <box height="100%" flexShrink={0} paddingBottom={1}>
      <ResizeHandle
        orientation="vertical"
        onDragStart={() => {
          widthDragStartRef.current = effectiveSidebarWidth;
        }}
        onDragMove={(_, { dx }) => {
          const nextWidth = computeVerticalDragWidth(
            widthDragStartRef.current,
            dx,
            sidebarPosition,
            stageInnerWidth,
          );
          setLiveSidebarWidth(nextWidth);
        }}
        onDragEnd={(_, { dx }) => {
          const nextWidth = computeVerticalDragWidth(
            widthDragStartRef.current,
            dx,
            sidebarPosition,
            stageInnerWidth,
          );
          setLiveSidebarWidth(nextWidth);
          onUpdateSettings?.({ sidebarWidth: nextWidth });
        }}
      />
    </box>
  );

  const mainColumn = (
    <box flexGrow={1} flexDirection="column">
      <EventFeed
        events={displayEvents}
        seats={displaySeats}
        humanSeat={isHumanPlayer ? config.humanSeat : undefined}
        humanRole={playerView?.self.role}
        wolfTeammates={playerView?.self.wolfTeammates}
        liveThoughts={useGodPerspective ? liveThoughts : undefined}
        runningActivity={runningActivity}
        showThoughts={showThoughts}
        showDetails={showDetails}
        messageWidth={messageWidth}
        messageAlign={messageAlign}
        scrollLines={scrollLines}
        height={
          !humanPrompt && effectiveFeedHeight > 0 ? effectiveFeedHeight : undefined
        }
        focused={focusPane === "feed"}
        title={
          config.mode === "god_human" && !isGameOver
            ? "上帝下凡"
            : useGodPerspective
              ? "上帝视角"
              : isDeadSpectator
                ? "出局观战"
                : "对局记录"
        }
        onFocus={() => setFocusPane("feed")}
      />

      {!humanPrompt ? (
        <ResizeHandle
          orientation="horizontal"
          dragLabel={
            effectiveFeedHeight > 0
              ? `聊天框 ${effectiveFeedHeight}行`
              : "聊天框 自动"
          }
          onDragStart={() => {
            feedDragStartRef.current =
              effectiveFeedHeight > 0 ? effectiveFeedHeight : maxFeedRows;
          }}
          onDragMove={(_, { dy }) => {
            const nextH = clampFeedHeight(
              feedDragStartRef.current + dy,
              maxFeedRows,
            );
            setLiveFeedHeight(nextH);
          }}
          onDragEnd={(_, { dy }) => {
            const nextH = clampFeedHeight(
              feedDragStartRef.current + dy,
              maxFeedRows,
            );
            setLiveFeedHeight(nextH);
            onUpdateSettings?.({ feedHeight: nextH });
          }}
        />
      ) : null}

      {/* Floating Connection Warning Log (visible by default on connection issues, auto-hidden once recovered) */}
      {hasConnectionWarning ? (
        <box
          flexShrink={0}
          flexDirection="column"
          marginTop={humanPrompt ? 1 : 0}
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
          marginTop={hasConnectionWarning || humanPrompt ? 1 : 0}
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

      {/* Floating Config Reload Warning Callout */}
      {hasConfigError && configNotice ? (
        <box
          flexShrink={0}
          flexDirection="column"
          marginTop={hasConnectionWarning || stoppedState || humanPrompt ? 1 : 0}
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

      {/* Floating Human Action Dock strictly confined to main column with drag-to-resize handle */}
      {humanPrompt ? (
        <>
          <ResizeHandle
            orientation="horizontal"
            dragLabel={`聊天框 ${effectiveChatInputHeight}行`}
            onDragStart={() => {
              chatDragStartRef.current = effectiveChatInputHeight;
            }}
            onDragMove={(_, { dy }) => {
              const nextH = clampChatInputHeight(
                chatDragStartRef.current - dy,
                stageInnerHeight,
              );
              setLiveChatInputHeight(nextH);
            }}
            onDragEnd={(_, { dy }) => {
              const nextH = clampChatInputHeight(
                chatDragStartRef.current - dy,
                stageInnerHeight,
              );
              setLiveChatInputHeight(nextH);
              onUpdateSettings?.({ chatInputHeight: nextH });
            }}
          />
          <HumanActionBar
            request={humanPrompt}
            inputHeight={effectiveChatInputHeight}
          />
          <box height={1} flexShrink={0} />
        </>
      ) : hasBottomCallout && effectiveFeedHeight === 0 ? (
        <box height={1} flexShrink={0} />
      ) : null}
    </box>
  );

  return (
    <PhaseThemeProvider phaseTone={phaseTone}>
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
          {configNotice ? (
            <>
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
              <span>{"  "}</span>
            </>
          ) : null}
          <span
            fg={
              config.mode === "god_human" ? theme.accent.gold : theme.ink.secondary
            }
          >
            {config.mode === "god"
              ? "上帝模式"
              : config.mode === "god_human"
                ? isGameOver
                  ? `上帝下凡 ${config.humanSeat}号（复盘）`
                  : `上帝下凡 ${config.humanSeat}号`
                : isGameOver
                  ? `人类模式 ${config.humanSeat}号（复盘）`
                  : isDeadSpectator
                    ? `人类模式 ${config.humanSeat}号（出局观战）`
                    : `人类模式 ${config.humanSeat}号`}
          </span>
          <span>{"  "}</span>
          <span bg={statusBg} fg={statusColor}>
            <strong>{` ${statusText} `}</strong>
          </span>
        </text>
      </box>

      {/* Main 2-Column Floating Stage (sidebar left|right + drag-to-resize gutters) */}
      <box
        flexDirection="row"
        flexGrow={1}
        width="100%"
        backgroundColor={theme.bg.canvas}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
      >
        {sidebarPosition === "left" ? (
          <>
            {sidebarColumn}
            {verticalHandle}
            {mainColumn}
          </>
        ) : (
          <>
            {mainColumn}
            {verticalHandle}
            {sidebarColumn}
          </>
        )}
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
          { key: "n", label: "昼夜" },
          { key: "r", label: "重载" },
          { key: "q", label: "返回" },
        ]}
        right={
          <text>
            <span
              fg={
                dayNightMode !== "off" && phaseTone === "night"
                  ? theme.accent.slateBlue
                  : theme.accent.gold
              }
            >
              {`${
                dayNightMode !== "off" && phaseTone === "night"
                  ? GLYPH.night
                  : dayNightMode !== "off" && phaseTone === "day"
                    ? GLYPH.day
                    : GLYPH.swatch
              } `}
            </span>
            <span fg={theme.ink.secondary}>
              {dayNightMode === "off"
                ? theme.name
                : phaseTone === "night"
                  ? `${theme.name} · 夜`
                  : phaseTone === "day"
                    ? `${theme.name} · 昼`
                    : `${theme.name} · ${DAY_NIGHT_THEME_LABELS[dayNightMode]}`}
            </span>
            {replayPath ? (
              <span fg={theme.ink.faint}>{`  ${basename(replayPath)}`}</span>
            ) : null}
          </text>
        }
      />
      </box>
    </PhaseThemeProvider>
  );
}
