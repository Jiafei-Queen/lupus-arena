import type {
  GameEvent,
  GodSeatInfo,
  PublicSeatInfo,
  SeatId,
} from "@lupus/protocol";
import {
  formatEvent,
  ROLE_LABELS,
  type FormattedEvent,
} from "../format.ts";
import { GLYPH, useTheme } from "../theme.ts";

interface EventFeedProps {
  events: GameEvent[];
  seats?: Array<PublicSeatInfo | GodSeatInfo>;
  liveThoughts?: Record<number, string>;
  showThoughts?: boolean;
  showDetails?: boolean;
  focused: boolean;
  title?: string;
  onFocus?: () => void;
}

function isGodSeat(seat: PublicSeatInfo | GodSeatInfo): seat is GodSeatInfo {
  return "role" in seat;
}

/**
 * Editorial reading measure (< 80 cols) so long Chinese/English speeches stay scannable on wide screens.
 */
const READABLE_MAX_WIDTH = 76;

export function EventFeed({
  events,
  seats = [],
  liveThoughts,
  showThoughts = true,
  showDetails = false,
  focused,
  title = "对局记录",
  onFocus,
}: EventFeedProps) {
  const { theme } = useTheme();
  const seatMap = new Map<SeatId, PublicSeatInfo | GodSeatInfo>();
  for (const s of seats) {
    seatMap.set(s.seat, s);
  }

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

  const getSeatRole = (seatId?: SeatId) => {
    if (seatId === undefined) return null;
    const info = seatMap.get(seatId);
    if (info && isGodSeat(info)) {
      return {
        label: ROLE_LABELS[info.role],
        color: theme.roles[info.role],
      };
    }
    return null;
  };

  const renderItem = (item: FormattedEvent, idx: number) => {
    const prevItem = idx > 0 ? visibleItems[idx - 1] : undefined;
    const nextItem = idx < visibleItems.length - 1 ? visibleItems[idx + 1] : undefined;

    switch (item.category) {
      case "divider":
        return (
          <box
            key={item.seq}
            flexDirection="column"
            maxWidth={READABLE_MAX_WIDTH}
            marginTop={1}
            marginBottom={1}
            border={["top"]}
            borderColor={theme.border.subtle}
            paddingTop={1}
          >
            <text>
              <span fg={item.tagColor}>
                <strong>{`${item.glyph ? `${item.glyph} ` : ""}${item.tag}`}</strong>
              </span>
              <span fg={theme.ink.secondary}>{`  ${item.body}`}</span>
            </text>
          </box>
        );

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
              : theme.bg.surface;

        return (
          <box
            key={item.seq}
            flexDirection="column"
            maxWidth={READABLE_MAX_WIDTH}
            marginBottom={hasNextInGroup ? 0 : 1}
            paddingLeft={2}
            paddingRight={2}
            border={["left"]}
            borderColor={railColor}
            backgroundColor={cardBg}
          >
            {!isContinuation ? (
              <text>
                <span fg={theme.ink.primary}>
                  <strong>{`${item.actorSeat ?? "?"}号`}</strong>
                </span>
                {role ? <span fg={role.color}>{`  ${role.label}`}</span> : null}
                {item.tag ? <span fg={item.tagColor}>{`  ${item.tag}`}</span> : null}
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
            maxWidth={READABLE_MAX_WIDTH}
            marginBottom={1}
            paddingLeft={2}
            paddingRight={1}
            border={["left"]}
            borderColor={theme.border.subtle}
          >
            <text>
              <span fg={theme.ink.muted}>{`${item.actorSeat ?? "?"}号 独白`}</span>
              <span fg={theme.ink.faint}>{`  ${item.tag}`}</span>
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
            maxWidth={READABLE_MAX_WIDTH}
            marginBottom={1}
            paddingLeft={1}
          >
            <text>
              <span fg={item.tagColor}>
                <strong>{`${item.glyph ?? GLYPH.diamond} ${item.tag}`}</strong>
              </span>
              <span fg={item.bodyColor ?? theme.ink.primary}>{`  ${item.body}`}</span>
            </text>
          </box>
        );

      case "error":
        return (
          <box
            key={item.seq}
            maxWidth={READABLE_MAX_WIDTH}
            marginBottom={1}
            paddingLeft={2}
            paddingRight={1}
            border={["left"]}
            borderColor={theme.accent.crimson}
            backgroundColor={theme.bg.errorTint}
          >
            <text>
              <span fg={theme.accent.crimson}>
                <strong>{`${GLYPH.warn} ${item.tag}`}</strong>
              </span>
              <span fg={theme.ink.primary}>{`  ${item.body}`}</span>
            </text>
          </box>
        );

      case "detail":
        return (
          <box key={item.seq} maxWidth={READABLE_MAX_WIDTH} paddingLeft={1}>
            <text>
              <span fg={theme.ink.faint}>{`${GLYPH.dot} `}</span>
              <span fg={item.tagColor}>{item.tag}</span>
              <span fg={theme.ink.muted}>{`  ${item.body}`}</span>
            </text>
          </box>
        );
    }
  };

  return (
    <box
      flexGrow={1}
      flexDirection="column"
      backgroundColor={theme.bg.canvas}
      onMouseDown={onFocus}
    >
      {/* Pane Subheader */}
      <box
        flexShrink={0}
        height={2}
        border={["bottom"]}
        borderColor={theme.border.subtle}
        paddingLeft={2}
        paddingRight={2}
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
      >
        <text>
          <span fg={focused ? theme.border.focus : theme.ink.faint}>
            {focused ? `${GLYPH.bar} ` : "  "}
          </span>
          <span fg={focused ? theme.ink.primary : theme.ink.secondary}>
            <strong>{title}</strong>
          </span>
        </text>
        <text>
          {hasAnyThought || liveThoughts ? (
            <>
              <span fg={showThoughts ? theme.ink.primary : theme.ink.muted}>
                t
              </span>
              <span fg={showThoughts ? theme.accent.gold : theme.ink.muted}>
                {showThoughts
                  ? " 独白"
                  : ` 独白(${hiddenThoughts})`}
              </span>
              <span fg={theme.ink.faint}>{"   "}</span>
            </>
          ) : null}
          <span fg={showDetails ? theme.ink.primary : theme.ink.muted}>d</span>
          <span fg={showDetails ? theme.accent.gold : theme.ink.muted}>
            {showDetails
              ? " 明细"
              : hiddenDetails > 0
                ? ` 明细(${hiddenDetails})`
                : " 明细"}
          </span>
        </text>
      </box>

      {/* Transcript Stream */}
      <scrollbox
        focused={focused}
        stickyScroll
        stickyStart="bottom"
        style={{
          flexGrow: 1,
          paddingLeft: 2,
          paddingRight: 2,
          paddingTop: 1,
          viewportOptions: {
            backgroundColor: theme.bg.canvas,
          },
          scrollbarOptions: {
            trackOptions: {
              foregroundColor: focused ? theme.border.focus : theme.border.strong,
              backgroundColor: theme.bg.panel,
            },
          },
        }}
      >
        {visibleItems.length === 0 && activeLiveEntries.length === 0 ? (
          <text fg={theme.ink.muted}>等待对局开始...</text>
        ) : (
          <>
            {visibleItems.map(renderItem)}
            {activeLiveEntries.map((entry) => (
              <box
                key={`live-${entry.seat}`}
                flexDirection="column"
                maxWidth={READABLE_MAX_WIDTH}
                marginBottom={1}
                paddingLeft={2}
                paddingRight={1}
                border={["left"]}
                borderColor={theme.accent.slateBlue}
              >
                <text fg={theme.accent.slateBlue}>
                  {`${entry.seat}号 思考中 ${GLYPH.thinking}`}
                </text>
                <text fg={theme.ink.secondary}>
                  <em>{entry.text}</em>
                </text>
              </box>
            ))}
          </>
        )}
      </scrollbox>
    </box>
  );
}
