import { basename } from "node:path";
import type { GameEvent, GodSeatInfo, Phase, SeatId } from "@lupus/protocol";
import { readJsonlReplay, type GameReplayMeta } from "@lupus/runtime";
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_FEED_HEIGHT,
  DEFAULT_MESSAGE_ALIGN,
  DEFAULT_SIDEBAR_POSITION,
  DEFAULT_SIDEBAR_SPLIT_PERCENT,
  DEFAULT_SIDEBAR_WIDTH,
  MIN_FEED_HEIGHT,
  type MessageAlign,
  type SidebarPosition,
  type TuiSettings,
} from "../config.ts";
import type { ConfigNotice } from "../config-watcher.ts";
import { PHASE_LABELS } from "../format.ts";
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
import { InspectorPanel } from "./InspectorPanel.tsx";
import { SeatList } from "./SeatList.tsx";
import {
  clampFeedHeight,
  clampSidebarWidth,
  computeSidebarPaneHeights,
  computeSidebarSplitPercentFromHeight,
  computeVerticalDragWidth,
  KeycapFooter,
  ResizeHandle,
} from "./ui.tsx";

interface ReplayScreenProps {
  filePath: string;
  configNotice?: ConfigNotice | null;
  onReloadConfig?: () => void;
  messageWidth: number;
  messageAlign?: MessageAlign;
  scrollLines: number;
  sidebarPosition?: SidebarPosition;
  sidebarWidth?: number;
  sidebarSplitPercent?: number;
  feedHeight?: number;
  onUpdateSettings?: (patch: Partial<TuiSettings>) => void;
  onExitToLobby: () => void;
}

export function ReplayScreen({
  filePath,
  configNotice,
  onReloadConfig,
  messageWidth,
  messageAlign = DEFAULT_MESSAGE_ALIGN,
  scrollLines,
  sidebarPosition = DEFAULT_SIDEBAR_POSITION,
  sidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  sidebarSplitPercent = DEFAULT_SIDEBAR_SPLIT_PERCENT,
  feedHeight = DEFAULT_FEED_HEIGHT,
  onUpdateSettings,
  onExitToLobby,
}: ReplayScreenProps) {
  const { cycleTheme, dayNightMode, cycleDayNightMode } = useTheme();
  const { width: termWidth, height: termHeight } = useTerminalDimensions();
  const [meta, setMeta] = useState<GameReplayMeta | null>(null);
  const [allEvents, setAllEvents] = useState<GameEvent[]>([]);
  const [cursor, setCursor] = useState<number>(0);
  const [selectedSeat, setSelectedSeat] = useState<SeatId>(1);
  const [focusPane, setFocusPane] = useState<"seats" | "feed" | "inspector">("feed");
  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const [showThoughts, setShowThoughts] = useState<boolean>(true);
  const [showDetails, setShowDetails] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [liveSidebarWidth, setLiveSidebarWidth] = useState(sidebarWidth);
  const [liveSplitPercent, setLiveSplitPercent] = useState(sidebarSplitPercent);
  const [liveFeedHeight, setLiveFeedHeight] = useState(feedHeight);

  useEffect(() => {
    setLiveSidebarWidth(sidebarWidth);
  }, [sidebarWidth]);
  useEffect(() => {
    setLiveSplitPercent(sidebarSplitPercent);
  }, [sidebarSplitPercent]);
  useEffect(() => {
    setLiveFeedHeight(feedHeight);
  }, [feedHeight]);

  const widthDragStartRef = useRef(sidebarWidth);
  const splitDragStartRef = useRef(12);
  const feedDragStartRef = useRef(20);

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
  const phaseTone = resolvePhaseTone(currentPhase, lastEvent?.type);
  const theme = usePhaseTheme(phaseTone);
  const isNightPhase = phaseTone === "night";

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
    if (key.name === "tab") {
      setFocusPane((p) =>
        p === "seats" ? "feed" : p === "feed" ? "inspector" : "seats",
      );
      return;
    }
    if (key.name === "c") {
      cycleTheme(1);
      return;
    }
    if (key.name === "n") {
      cycleDayNightMode(1);
      return;
    }
    if (key.name === "r" && onReloadConfig) {
      onReloadConfig();
      return;
    }
    if (key.name === "t") {
      setShowThoughts((v) => !v);
      return;
    }
    if (key.name === "d") {
      setShowDetails((v) => !v);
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
    if (key.name && /^[1-9]$/.test(key.name)) {
      const n = Number(key.name);
      if (n >= 1 && n <= seatCount) setSelectedSeat(n);
    }
  });

  if (error) {
    return (
      <box
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
        padding={2}
        backgroundColor={theme.bg.canvas}
        width="100%"
        height="100%"
      >
        <box
          flexDirection="column"
          gap={1}
          padding={2}
          backgroundColor={theme.bg.errorTint}
          maxWidth={68}
        >
          <text>
            <span bg={theme.accent.crimson} fg={theme.ink.inverse}>
              <strong>{` ${GLYPH.warn} 加载失败 `}</strong>
            </span>
            <span fg={theme.ink.primary}>{`  无法加载回放文件：${error}`}</span>
          </text>
          <text fg={theme.ink.secondary}>按 Esc 或 q 返回大厅。</text>
        </box>
      </box>
    );
  }

  const stageInnerWidth = Math.max(40, termWidth - 2);
  const stageInnerHeight = Math.max(12, termHeight - 3);
  const sidebarContentHeight = Math.max(10, stageInnerHeight - 1);
  const effectiveSidebarWidth = clampSidebarWidth(liveSidebarWidth, stageInnerWidth);
  const { seatHeight } = computeSidebarPaneHeights(
    sidebarContentHeight,
    liveSplitPercent,
  );
  const maxFeedRows = Math.max(MIN_FEED_HEIGHT, stageInnerHeight - 1);
  const effectiveFeedHeight =
    liveFeedHeight > 0 ? clampFeedHeight(liveFeedHeight, maxFeedRows) : 0;

  const sidebarColumn = (
    <box
      width={effectiveSidebarWidth}
      flexShrink={0}
      flexDirection="column"
      paddingBottom={1}
    >
      <SeatList
        seats={seats}
        selectedSeat={selectedSeat}
        awaitingSeats={new Set()}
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
        mode="god"
        selectedSeat={selectedSeat}
        godSeat={seats.find((s) => s.seat === selectedSeat)}
        events={visibleEvents}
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
        events={visibleEvents}
        seats={seats}
        showThoughts={showThoughts}
        showDetails={showDetails}
        messageWidth={messageWidth}
        messageAlign={messageAlign}
        scrollLines={scrollLines}
        height={effectiveFeedHeight > 0 ? effectiveFeedHeight : undefined}
        focused={focusPane === "feed"}
        title={`回放  ${basename(filePath)}`}
        onFocus={() => setFocusPane("feed")}
      />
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
          const nextH = clampFeedHeight(feedDragStartRef.current + dy, maxFeedRows);
          setLiveFeedHeight(nextH);
        }}
        onDragEnd={(_, { dy }) => {
          const nextH = clampFeedHeight(feedDragStartRef.current + dy, maxFeedRows);
          setLiveFeedHeight(nextH);
          onUpdateSettings?.({ feedHeight: nextH });
        }}
      />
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
          <span bg={theme.accent.plum} fg={theme.ink.inverse}>
            <strong>{" LUPUS "}</strong>
          </span>
          <span bg={theme.accentTint.plum} fg={theme.accent.plum}>
            {" 回放 "}
          </span>
          <span fg={theme.ink.secondary}>{`  ${meta?.presetId ?? "加载中..."}  `}</span>
          <span
            bg={isNightPhase ? theme.bg.nightTint : theme.bg.dayTint}
            fg={isNightPhase ? theme.accent.slateBlue : theme.accent.gold}
          >
            <strong>{` ${isNightPhase ? GLYPH.night : GLYPH.day} 第 ${currentDay} 天 · ${PHASE_LABELS[currentPhase]} `}</strong>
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
          <span bg={theme.bg.surface} fg={theme.ink.primary}>
            {` ${cursor} / ${allEvents.length} `}
          </span>
          <span>{"  "}</span>
          <span
            bg={autoPlay ? theme.accentTint.sage : theme.bg.surface}
            fg={autoPlay ? theme.accent.sage : theme.ink.secondary}
          >
            <strong>
              {autoPlay ? ` ${GLYPH.play} 自动播放 ` : ` ${GLYPH.pause} 手动 `}
            </strong>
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
          { key: "←→", label: "单步" },
          { key: "Space", label: "自动" },
          { key: "Home/End", label: "首尾" },
          { key: "Tab", label: "切面板" },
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
                  : dayNightMode !== "off" && phaseTone === "day"
                    ? theme.accent.gold
                    : theme.accent.plum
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
          </text>
        }
      />
      </box>
    </PhaseThemeProvider>
  );
}
