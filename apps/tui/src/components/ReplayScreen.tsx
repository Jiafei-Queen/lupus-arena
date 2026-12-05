import type { GameEvent, GodSeatInfo, Phase, SeatId } from "@lupus/protocol";
import { readJsonlReplay, type GameReplayMeta } from "@lupus/runtime";
import { useKeyboard } from "@opentui/react";
import { useEffect, useMemo, useState } from "react";
import { PHASE_LABELS } from "../format.ts";
import { EventFeed } from "./EventFeed.tsx";
import { InspectorPanel } from "./InspectorPanel.tsx";
import { SeatList } from "./SeatList.tsx";

interface ReplayScreenProps {
  filePath: string;
  onExitToLobby: () => void;
}

export function ReplayScreen({ filePath, onExitToLobby }: ReplayScreenProps) {
  const [meta, setMeta] = useState<GameReplayMeta | null>(null);
  const [allEvents, setAllEvents] = useState<GameEvent[]>([]);
  const [cursor, setCursor] = useState<number>(0);
  const [selectedSeat, setSelectedSeat] = useState<SeatId>(1);
  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    readJsonlReplay(filePath)
      .then((data) => {
        setMeta(data.meta);
        setAllEvents(data.events);
        setCursor(data.events.length);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, [filePath]);

  useEffect(() => {
    if (!autoPlay) return;
    if (cursor >= allEvents.length) {
      setAutoPlay(false);
      return;
    }
    const timer = setInterval(() => {
      setCursor((c) => {
        if (c >= allEvents.length) {
          setAutoPlay(false);
          return c;
        }
        return c + 1;
      });
    }, 500);
    return () => clearInterval(timer);
  }, [autoPlay, cursor, allEvents.length]);

  const visibleEvents = useMemo(
    () => allEvents.slice(0, cursor),
    [allEvents, cursor],
  );

  const seats = useMemo<GodSeatInfo[]>(() => {
    if (!meta) return [];
    const map = new Map<SeatId, GodSeatInfo>();
    for (const p of meta.players) {
      map.set(p.seat, {
        seat: p.seat,
        name: p.name,
        kind: p.kind,
        alive: true,
        role: "villager",
        camp: "villagers",
      });
    }
    for (const ev of visibleEvents) {
      if (ev.type === "role_assigned") {
        const s = map.get(ev.seat);
        if (s) {
          s.role = ev.role;
          s.camp = ev.camp;
        }
      } else if (ev.type === "player_died") {
        const s = map.get(ev.seat);
        if (s) {
          s.alive = false;
          s.deathCause = ev.cause;
          s.diedOnDay = ev.day;
        }
      }
    }
    return [...map.values()].sort((a, b) => a.seat - b.seat);
  }, [meta, visibleEvents]);

  const lastEvent = visibleEvents[visibleEvents.length - 1];
  const currentDay = lastEvent?.day ?? 0;
  const currentPhase: Phase = lastEvent?.phase ?? "Setup";
  const seatCount = seats.length || 6;

  useKeyboard((key) => {
    if (key.name === "q" || key.name === "escape") {
      onExitToLobby();
      return;
    }
    if (key.name === "left" || key.name === "h") {
      setAutoPlay(false);
      setCursor((c) => Math.max(0, c - 1));
      return;
    }
    if (key.name === "right" || key.name === "l") {
      setAutoPlay(false);
      setCursor((c) => Math.min(allEvents.length, c + 1));
      return;
    }
    if (key.name === "home") {
      setAutoPlay(false);
      setCursor(0);
      return;
    }
    if (key.name === "end") {
      setAutoPlay(false);
      setCursor(allEvents.length);
      return;
    }
    if (key.name === "space") {
      if (cursor >= allEvents.length) {
        setCursor(0);
        setAutoPlay(true);
      } else {
        setAutoPlay((v) => !v);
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
    if (key.name && /^[1-9]$/.test(key.name)) {
      const n = Number(key.name);
      if (n >= 1 && n <= seatCount) setSelectedSeat(n);
    }
  });

  if (error) {
    return (
      <box flexDirection="column" padding={2} gap={1} backgroundColor="#1a1b26" width="100%" height="100%">
        <text fg="#f7768e">{`无法加载回放文件: ${error}`}</text>
        <text fg="#a9b1d6">按 Esc 或 q 返回大厅。</text>
      </box>
    );
  }

  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor="#1a1b26">
      <box
        border
        borderColor="#bb9af7"
        flexShrink={0}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="row"
        justifyContent="space-between"
      >
        <text>
          <span fg="#bb9af7">
            <strong>📼 LUPUS REPLAY</strong>
          </span>
          <span fg="#565f89"> | </span>
          <span fg="#c0caf5">{meta?.presetId ?? "loading..."}</span>
          <span fg="#565f89"> | </span>
          <span fg="#e0af68">{`第 ${currentDay} 天`}</span>
          <span fg="#565f89"> · </span>
          <span fg="#7dcfff">{PHASE_LABELS[currentPhase]}</span>
        </text>
        <text fg="#9ece6a">
          {`进度 ${cursor}/${allEvents.length} ${autoPlay ? "▶ 自动播放" : "⏸ 手动"}`}
        </text>
      </box>

      <box flexDirection="row" flexGrow={1} width="100%">
        <SeatList
          seats={seats}
          selectedSeat={selectedSeat}
          awaitingSeats={new Set()}
          focused={false}
        />
        <EventFeed
          events={visibleEvents}
          focused={true}
          title={`回放事件流 (${filePath})`}
        />
        <InspectorPanel
          mode="god"
          selectedSeat={selectedSeat}
          godSeat={seats.find((s) => s.seat === selectedSeat)}
          events={visibleEvents}
          focused={false}
        />
      </box>

      <box border borderColor="#414868" flexShrink={0} paddingLeft={1} paddingRight={1}>
        <text fg="#a9b1d6">
          ←/→ 单步回放 · Space 自动播放/暂停 · Home/End 首尾 · ↑/↓ 切换透视座位 · q/Esc 返回大厅
        </text>
      </box>
    </box>
  );
}
