import { join } from "node:path";
import { PRESETS } from "@lupus/core";
import type { GodView, PlayerView, SeatId } from "@lupus/protocol";
import {
  AIPlayerController,
  GameRunner,
  HumanPlayerController,
  JsonlEventStore,
  MemoryEventStore,
  type HumanPromptRequest,
  type PlayerController,
} from "@lupus/runtime";
import { useKeyboard } from "@opentui/react";
import { useEffect, useRef, useState } from "react";
import {
  getReplayDir,
  type GameLaunchConfig,
  type LineupProfile,
} from "../config.ts";
import { createDemoBotController } from "../demo-bot.ts";
import { CAMP_LABELS, PHASE_LABELS } from "../format.ts";
import { EventFeed } from "./EventFeed.tsx";
import { HumanActionBar } from "./HumanActionBar.tsx";
import { InspectorPanel } from "./InspectorPanel.tsx";
import { SeatList } from "./SeatList.tsx";

interface GameScreenProps {
  config: GameLaunchConfig;
  profile: LineupProfile;
  onExitToLobby: () => void;
}

type FocusPane = "seats" | "feed" | "inspector";

export function GameScreen({
  config,
  profile,
  onExitToLobby,
}: GameScreenProps) {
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [replayPath, setReplayPath] = useState<string | null>(null);

  useEffect(() => {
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
                    setHumanPrompt(null);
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
    });
    runnerRef.current = runner;

    const syncViews = () => {
      setGodView(runner.getGodView());
      if (config.mode === "human") {
        setPlayerView(runner.getPlayerView(config.humanSeat));
      }
    };

    syncViews();

    const unsubscribe = runner.subscribe((rtEvent) => {
      switch (rtEvent.type) {
        case "awaiting_action": {
          const seats = new Set(rtEvent.pending.actions.map((a) => a.seat));
          setAwaitingSeats(seats);
          // Clear previous live thought for seats about to act
          setLiveThoughts((prev) => {
            const next = { ...prev };
            for (const s of seats) next[s] = "";
            return next;
          });
          // In spectator mode, auto-follow the currently acting seat for sequential turns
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
          setErrorMessage(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      unsubscribe();
      abortController.abort();
      runnerRef.current = null;
    };
  }, [config, profile]);

  const isGameOver = godView?.phase === "GameOver";
  // Strictly enforce perspective isolation: human players only unlock GodView after GameOver
  const useGodPerspective = config.mode === "spectator" || isGameOver;
  const seatCount = godView?.seats.length ?? PRESETS[config.presetId].roles.length;

  useKeyboard((key) => {
    // When human text input is active, only Escape exits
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

    if (key.name === "space" && !humanPrompt && !isGameOver) {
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

    if (key.name === "up" || key.name === "k") {
      setSelectedSeat((s) => ((s - 2 + seatCount) % seatCount) + 1);
      return;
    }
    if (key.name === "down" || key.name === "j") {
      setSelectedSeat((s) => (s % seatCount) + 1);
      return;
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
  const statusBadge = isGameOver
    ? `🏁 ${godView?.winner ? CAMP_LABELS[godView.winner] : "结束"}胜`
    : paused
      ? "⏸ 已暂停"
      : humanPrompt
        ? "✍️ 等待你的操作"
        : "▶ 进行中";

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor="#1a1b26"
    >
      {/* Top Status Bar */}
      <box
        border
        borderColor="#414868"
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="row"
        justifyContent="space-between"
      >
        <text>
          <span fg="#7aa2f7">
            <strong>🐺 LUPUS</strong>
          </span>
          <span fg="#565f89"> | </span>
          <span fg="#c0caf5">{PRESETS[config.presetId].name}</span>
          <span fg="#565f89"> | </span>
          <span fg="#e0af68">{`第 ${displayDay} 天`}</span>
          <span fg="#565f89"> · </span>
          <span fg="#7dcfff">{PHASE_LABELS[displayPhase]}</span>
        </text>
        <text>
          <span fg="#bb9af7">
            {config.mode === "spectator"
              ? "上帝观战"
              : isGameOver
                ? `玩家 #${config.humanSeat} (已解锁上帝复盘)`
                : `玩家 #${config.humanSeat}`}
          </span>
          <span fg="#565f89"> | </span>
          <span fg={isGameOver ? "#9ece6a" : paused ? "#e0af68" : "#73daca"}>
            {statusBadge}
          </span>
        </text>
      </box>

      {/* Main 3-Pane Body */}
      <box flexDirection="row" flexGrow={1} width="100%">
        <SeatList
          seats={displaySeats}
          selectedSeat={selectedSeat}
          awaitingSeats={awaitingSeats}
          humanSeat={config.mode === "human" ? config.humanSeat : undefined}
          humanRole={playerView?.self.role}
          wolfTeammates={playerView?.self.wolfTeammates}
          focused={focusPane === "seats"}
        />

        <EventFeed
          events={displayEvents}
          focused={focusPane === "feed"}
          title={useGodPerspective ? "上帝事件流" : "对局事件流"}
        />

        <InspectorPanel
          mode={useGodPerspective ? "god" : "player"}
          selectedSeat={selectedSeat}
          godSeat={selectedGodSeat}
          playerSelf={playerView?.self}
          events={displayEvents}
          liveThought={useGodPerspective ? liveThoughts[selectedSeat] : undefined}
          focused={focusPane === "inspector"}
        />
      </box>

      {/* Error Banner if any */}
      {errorMessage ? (
        <box border borderColor="#f7768e" paddingLeft={1} paddingRight={1}>
          <text fg="#f7768e">{`运行错误: ${errorMessage}`}</text>
        </box>
      ) : null}

      {/* Bottom Human Action Bar or Hotkey Bar */}
      {humanPrompt ? (
        <HumanActionBar request={humanPrompt} />
      ) : (
        <box
          border
          borderColor="#414868"
          flexShrink={0}
          paddingLeft={1}
          paddingRight={1}
          flexDirection="row"
          justifyContent="space-between"
        >
          <text fg="#a9b1d6">
            Space 暂停/继续 · ↑/↓ 或 1-9 切换透视座位 · Tab 切换面板 · q/Esc 返回大厅
          </text>
          {replayPath ? (
            <text fg="#565f89">{`录像: ${replayPath}`}</text>
          ) : null}
        </box>
      )}
    </box>
  );
}
