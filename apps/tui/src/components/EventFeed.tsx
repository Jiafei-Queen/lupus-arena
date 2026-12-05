import type { ScrollBoxRenderable } from "@opentui/core";
import type {
  GameEvent,
  GodSeatInfo,
  PublicSeatInfo,
  SeatId,
} from "@lupus/protocol";
import { useMemo, useRef } from "react";
import {
  DEFAULT_MESSAGE_ALIGN,
  DEFAULT_MESSAGE_WIDTH,
  DEFAULT_SCROLL_LINES,
  type MessageAlign,
} from "../config.ts";
import {
  formatEvent,
  ROLE_LABELS,
  type FormattedEvent,
} from "../format.ts";
import {
  BLOCK_RAIL_CHARS,
  GLYPH,
  THICK_RAIL_CHARS,
  useTheme,
  type ThemePalette,
} from "../theme.ts";
import {
  createFixedScrollAccel,
  handleScrollBoxKeyDown,
  PaneHeader,
} from "./ui.tsx";

export interface RunningActivityDisplay {
  spinner: string;
  badge: string;
  detail: string;
  elapsed: string;
  isRetrying?: boolean;
}

interface EventFeedProps {
  events: GameEvent[];
  seats?: Array<PublicSeatInfo | GodSeatInfo>;
  humanSeat?: SeatId;
  humanRole?: GodSeatInfo["role"];
  wolfTeammates?: SeatId[];
  liveThoughts?: Record<number, string>;
  runningActivity?: RunningActivityDisplay | null;
  showThoughts?: boolean;
  showDetails?: boolean;
  messageWidth?: number;
  messageAlign?: MessageAlign;
  scrollLines?: number;
  height?: number;
  focused: boolean;
  title?: string;
  onFocus?: () => void;
}

export interface SeatRoleBadge {
  label: string;
  color: string;
  bg: string;
}

function isGodSeat(seat: PublicSeatInfo | GodSeatInfo): seat is GodSeatInfo {
  return "role" in seat;
}

export function resolveSeatRoleBadge(
  seatId: SeatId | undefined,
  seatInfo: PublicSeatInfo | GodSeatInfo | undefined,
  theme: ThemePalette,
  options?: {
    humanSeat?: SeatId;
    humanRole?: GodSeatInfo["role"];
    wolfTeammates?: ReadonlySet<SeatId>;
  },
): SeatRoleBadge | null {
  if (seatId === undefined) return null;
  if (seatInfo && isGodSeat(seatInfo)) {
    return {
      label: ROLE_LABELS[seatInfo.role],
      color: theme.roles[seatInfo.role],
      bg: theme.roleTint[seatInfo.role],
    };
  }
  if (options?.humanSeat === seatId && options.humanRole) {
    return {
      label: ROLE_LABELS[options.humanRole],
      color: theme.roles[options.humanRole],
      bg: theme.roleTint[options.humanRole],
    };
  }
  if (options?.wolfTeammates?.has(seatId)) {
    return {
      label: "狼队友",
      color: theme.roles.werewolf,
      bg: theme.roleTint.werewolf,
    };
  }
  return null;
}

export function EventFeed({
  events,
  seats = [],
  humanSeat,
  humanRole,
  wolfTeammates,
  liveThoughts,
  runningActivity,
  showThoughts = true,
  showDetails = false,
  messageWidth = DEFAULT_MESSAGE_WIDTH,
  messageAlign = DEFAULT_MESSAGE_ALIGN,
  scrollLines = DEFAULT_SCROLL_LINES,
  height,
  focused,
  title = "对局记录",
  onFocus,
}: EventFeedProps) {
  const { theme } = useTheme();
  const scrollRef = useRef<ScrollBoxRenderable | null>(null);
  const scrollAccel = useMemo(
    () => createFixedScrollAccel(scrollLines),
    [scrollLines],
  );
  const readableMaxWidth = Math.max(20, Math.round(messageWidth));
  const thoughtMaxWidth = Math.max(20, readableMaxWidth - 2);
  const streamAlignItems =
    messageAlign === "center"
      ? "center"
      : messageAlign === "right"
        ? "flex-end"
        : "flex-start";
  const seatMap = new Map<SeatId, PublicSeatInfo | GodSeatInfo>();
  for (const s of seats) {
    seatMap.set(s.seat, s);
  }
  const teammateSet = new Set(wolfTeammates ?? []);

  const allFormatted = events
    .map((ev) => formatEvent(ev, theme))
    .filter((item): item is FormattedEvent => item !== null);

  let hiddenThoughts = 0;
  let hiddenDetails = 0;

  const visibleItems: FormattedEvent[] = [];
  for (const item of allFormatted) {
    if (item.category === "thought" && !showThoughts) {
      hiddenThoughts++;
      continue;
    }
    if (item.category === "detail" && !showDetails) {
      hiddenDetails++;
      continue;
    }
    visibleItems.push(item);
  }

  const activeLiveEntries =
    showThoughts && liveThoughts
      ? Object.entries(liveThoughts)
          .map(([seatStr, text]) => ({ seat: Number(seatStr), text: text.trim() }))
          .filter((entry) => entry.text.length > 0)
      : [];

  const hasAnyThought = allFormatted.some((i) => i.category === "thought");

  const getSeatRole = (seatId?: SeatId) =>
    resolveSeatRoleBadge(seatId, seatId !== undefined ? seatMap.get(seatId) : undefined, theme, {
      humanSeat,
      humanRole,
      wolfTeammates: teammateSet,
    });

  const renderItem = (item: FormattedEvent, idx: number) => {
    const prevItem = idx > 0 ? visibleItems[idx - 1] : undefined;
    const nextItem = idx < visibleItems.length - 1 ? visibleItems[idx + 1] : undefined;

    switch (item.category) {
      case "divider": {
        const bannerBg =
          item.dividerTone === "night"
            ? theme.bg.nightTint
            : item.dividerTone === "victory_villagers"
              ? theme.bg.successTint
              : item.dividerTone === "victory_wolves"
                ? theme.bg.errorTint
                : theme.bg.dayTint;

        const bannerAccent = item.accentColor ?? item.tagColor;

        return (
          <box
            key={item.seq}
            flexDirection="row"
            maxWidth={readableMaxWidth}
            marginTop={idx === 0 ? 0 : 1}
            marginBottom={1}
            paddingLeft={1}
            paddingRight={2}
            backgroundColor={bannerBg}
            border={["left"]}
            borderColor={bannerAccent}
            customBorderChars={THICK_RAIL_CHARS}
          >
            <text>
              <span bg={bannerAccent} fg={theme.ink.inverse}>
                <strong>{` ${item.glyph ? `${item.glyph} ` : ""}${item.tag} `}</strong>
              </span>
              <span fg={theme.ink.primary}>{`  ${item.body}`}</span>
            </text>
          </box>
        );
      }

      case "speech": {
        const isSameGroup = (other?: FormattedEvent) =>
          other?.category === "speech" &&
          other.actorSeat === item.actorSeat &&
          other.day === item.day &&
          other.speechTone === item.speechTone;

        const isContinuation = isSameGroup(prevItem);
        const hasNextInGroup = isSameGroup(nextItem);

        const role = getSeatRole(item.actorSeat);
        const railColor =
          item.speechTone === "wolf"
            ? theme.accent.crimson
            : item.speechTone === "last_words"
              ? theme.accent.plum
              : item.speechTone === "pk"
                ? theme.accent.amber
                : role?.color ?? theme.border.strong;

        const cardBg =
          item.speechTone === "wolf"
            ? theme.bg.wolfTint
            : item.speechTone === "last_words"
              ? theme.bg.lastWordsTint
              : item.speechTone === "pk"
                ? theme.bg.pkTint
                : theme.bg.surface;

        return (
          <box
            key={item.seq}
            flexDirection="column"
            maxWidth={readableMaxWidth}
            marginBottom={hasNextInGroup ? 0 : 1}
            paddingLeft={1}
            paddingRight={2}
            border={["left"]}
            borderColor={railColor}
            customBorderChars={BLOCK_RAIL_CHARS}
            backgroundColor={cardBg}
          >
            {!isContinuation ? (
              <text>
                <span fg={theme.ink.primary}>
                  <strong>{`${item.actorSeat ?? "?"}号`}</strong>
                </span>
                {role ? (
                  <>
                    <span>{" "}</span>
                    <span bg={role.bg} fg={role.color}>
                      {` ${role.label} `}
                    </span>
                  </>
                ) : null}
                {item.tag ? (
                  <>
                    <span>{" "}</span>
                    <span bg={item.tagBg ?? theme.bg.elevated} fg={item.tagColor}>
                      {` ${item.tag} `}
                    </span>
                  </>
                ) : null}
              </text>
            ) : null}
            <text fg={item.bodyColor ?? theme.ink.primary}>{item.body}</text>
          </box>
        );
      }

      case "thought":
        return (
          <box
            key={item.seq}
            flexDirection="column"
            maxWidth={thoughtMaxWidth}
            marginLeft={2}
            marginBottom={1}
            paddingLeft={2}
            paddingRight={2}
            backgroundColor={theme.bg.thoughtTint}
          >
            <text>
              <span fg={theme.ink.faint}>{`${GLYPH.diamondOpen} `}</span>
              <span fg={theme.ink.muted}>{`${item.actorSeat ?? "?"}号 独白`}</span>
              <span fg={theme.ink.faint}>{`  ${GLYPH.dot}  ${item.tag}`}</span>
            </text>
            <text fg={theme.ink.secondary}>
              <em>{item.body}</em>
            </text>
          </box>
        );

      case "decision":
        return (
          <box
            key={item.seq}
            maxWidth={readableMaxWidth}
            marginBottom={1}
            paddingLeft={1}
          >
            <text>
              <span bg={item.tagBg ?? theme.bg.surface} fg={item.tagColor}>
                <strong>{` ${item.glyph ?? GLYPH.diamond} ${item.tag} `}</strong>
              </span>
              <span fg={item.bodyColor ?? theme.ink.primary}>{`  ${item.body}`}</span>
            </text>
          </box>
        );

      case "error":
        return (
          <box
            key={item.seq}
            maxWidth={readableMaxWidth}
            marginBottom={1}
            paddingLeft={1}
            paddingRight={2}
            border={["left"]}
            borderColor={theme.accent.crimson}
            customBorderChars={THICK_RAIL_CHARS}
            backgroundColor={theme.bg.errorTint}
          >
            <text>
              <span bg={theme.accent.crimson} fg={theme.ink.inverse}>
                <strong>{` ${GLYPH.warn} ${item.tag} `}</strong>
              </span>
              <span fg={theme.ink.primary}>{`  ${item.body}`}</span>
            </text>
          </box>
        );

      case "detail":
        return (
          <box key={item.seq} maxWidth={readableMaxWidth} paddingLeft={2}>
            <text>
              <span fg={theme.ink.faint}>{`${GLYPH.dot} `}</span>
              <span fg={item.tagColor}>{item.tag}</span>
              <span fg={theme.ink.muted}>{`  ${item.body}`}</span>
            </text>
          </box>
        );
    }
  };

  const hasExplicitHeight = typeof height === "number" && height > 0;

  return (
    <box
      flexGrow={hasExplicitHeight ? 0 : 1}
      flexShrink={hasExplicitHeight ? 0 : 1}
      height={hasExplicitHeight ? height : undefined}
      flexDirection="column"
      backgroundColor={theme.bg.panel}
      onMouseDown={onFocus}
    >
      <PaneHeader
        title={title}
        focused={focused}
        right={
          <text>
            {runningActivity ? (
              <>
                <span
                  bg={
                    runningActivity.isRetrying
                      ? theme.accent.amber
                      : theme.accent.slateBlue
                  }
                  fg={theme.ink.inverse}
                >
                  <strong>
                    {` ${runningActivity.spinner} ${runningActivity.badge} ${runningActivity.elapsed} `}
                  </strong>
                </span>
                <span>{" "}</span>
              </>
            ) : null}
            {hasAnyThought || liveThoughts ? (
              <>
                <span
                  bg={showThoughts ? theme.accentTint.gold : theme.bg.canvas}
                  fg={showThoughts ? theme.accent.gold : theme.ink.muted}
                >
                  {showThoughts ? " t 独白 " : ` t 独白(${hiddenThoughts}) `}
                </span>
                <span>{" "}</span>
              </>
            ) : null}
            <span
              bg={showDetails ? theme.accentTint.gold : theme.bg.canvas}
              fg={showDetails ? theme.accent.gold : theme.ink.muted}
            >
              {showDetails
                ? " d 明细 "
                : hiddenDetails > 0
                  ? ` d 明细(${hiddenDetails}) `
                  : " d 明细 "}
            </span>
          </text>
        }
      />

      {/* Transcript Stream */}
      <scrollbox
        ref={scrollRef}
        focused={focused}
        stickyScroll
        stickyStart="bottom"
        scrollAcceleration={scrollAccel}
        onKeyDown={(key) => handleScrollBoxKeyDown(key, scrollRef.current, scrollLines)}
        style={{
          flexGrow: 1,
          paddingLeft: 2,
          paddingRight: 2,
          paddingTop: 1,
          paddingBottom: 1,
          viewportOptions: {
            backgroundColor: theme.bg.panel,
          },
          scrollbarOptions: {
            trackOptions: {
              foregroundColor: focused ? theme.border.focus : theme.border.strong,
              backgroundColor: theme.bg.canvas,
            },
          },
        }}
      >
        {visibleItems.length === 0 &&
        activeLiveEntries.length === 0 &&
        !runningActivity ? (
          <box width="100%" flexDirection="column" alignItems={streamAlignItems}>
            <box width="100%" maxWidth={readableMaxWidth} flexDirection="column">
              <text fg={theme.ink.muted}>等待对局开始...</text>
            </box>
          </box>
        ) : (
          <box width="100%" flexDirection="column" alignItems={streamAlignItems}>
            <box width="100%" maxWidth={readableMaxWidth} flexDirection="column">
              {visibleItems.map(renderItem)}
              {activeLiveEntries.map((entry) => (
                <box
                  key={`live-${entry.seat}`}
                  flexDirection="column"
                  maxWidth={thoughtMaxWidth}
                  marginLeft={2}
                  marginBottom={1}
                  paddingLeft={1}
                  paddingRight={2}
                  border={["left"]}
                  borderColor={theme.accent.slateBlue}
                  customBorderChars={THICK_RAIL_CHARS}
                  backgroundColor={theme.bg.nightTint}
                >
                  <text>
                    <span bg={theme.accent.slateBlue} fg={theme.ink.inverse}>
                      <strong>
                        {` ${runningActivity?.spinner ?? GLYPH.thinking} ${entry.seat}号 思考中 `}
                      </strong>
                    </span>
                    {runningActivity?.elapsed ? (
                      <span fg={theme.ink.muted}>{`  ${runningActivity.elapsed}`}</span>
                    ) : null}
                  </text>
                  <text fg={theme.ink.secondary}>
                    <em>{entry.text}</em>
                  </text>
                </box>
              ))}
              {runningActivity && activeLiveEntries.length === 0 ? (
                <box
                  flexDirection="row"
                  maxWidth={readableMaxWidth}
                  marginTop={visibleItems.length > 0 ? 1 : 0}
                  marginBottom={1}
                  paddingLeft={1}
                  paddingRight={2}
                  backgroundColor={
                    runningActivity.isRetrying
                      ? theme.accentTint.amber
                      : theme.bg.nightTint
                  }
                  border={["left"]}
                  borderColor={
                    runningActivity.isRetrying
                      ? theme.accent.amber
                      : theme.accent.slateBlue
                  }
                  customBorderChars={THICK_RAIL_CHARS}
                >
                  <text>
                    <span
                      bg={
                        runningActivity.isRetrying
                          ? theme.accent.amber
                          : theme.accent.slateBlue
                      }
                      fg={theme.ink.inverse}
                    >
                      <strong>
                        {` ${runningActivity.spinner} ${
                          runningActivity.isRetrying ? "重试中" : "运行中"
                        } `}
                      </strong>
                    </span>
                    <span fg={theme.ink.primary}>{`  ${runningActivity.detail}`}</span>
                    <span fg={theme.ink.muted}>{`  (${runningActivity.elapsed})`}</span>
                  </text>
                </box>
              ) : null}
            </box>
          </box>
        )}
      </scrollbox>
    </box>
  );
}
