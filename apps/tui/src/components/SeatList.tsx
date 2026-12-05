import type { GodSeatInfo, PublicSeatInfo, SeatId } from "@lupus/protocol";
import { ROLE_LABELS } from "../format.ts";
import { GLYPH, useTheme } from "../theme.ts";

interface SeatListProps {
  seats: Array<PublicSeatInfo | GodSeatInfo>;
  selectedSeat: SeatId;
  awaitingSeats: Set<SeatId>;
  humanSeat?: SeatId;
  humanRole?: GodSeatInfo["role"];
  wolfTeammates?: SeatId[];
  focused: boolean;
  onSelectSeat?: (seat: SeatId) => void;
  onFocus?: () => void;
}

function isGodSeat(seat: PublicSeatInfo | GodSeatInfo): seat is GodSeatInfo {
  return "role" in seat;
}

const MAX_LABEL_LEN = 24;

export function SeatList({
  seats,
  selectedSeat,
  awaitingSeats,
  humanSeat,
  humanRole,
  wolfTeammates,
  focused,
  onSelectSeat,
  onFocus,
}: SeatListProps) {
  const { theme } = useTheme();
  const teammateSet = new Set(wolfTeammates ?? []);
  const aliveCount = seats.filter((s) => s.alive).length;

  return (
    <box
      width="100%"
      height="52%"
      flexShrink={0}
      flexDirection="column"
      backgroundColor={theme.bg.panel}
      onMouseDown={onFocus}
    >
      {/* Pane Subheader */}
      <box
        flexShrink={0}
        height={2}
        border={["bottom"]}
        borderColor={theme.border.subtle}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
      >
        <text>
          <span fg={focused ? theme.border.focus : theme.ink.faint}>
            {focused ? `${GLYPH.bar} ` : "  "}
          </span>
          <span fg={focused ? theme.ink.primary : theme.ink.secondary}>
            <strong>座位</strong>
          </span>
        </text>
        <text fg={theme.ink.muted}>{`${aliveCount}/${seats.length} 存活`}</text>
      </box>

      <scrollbox
        focused={false}
        style={{
          flexGrow: 1,
          paddingTop: 1,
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
        {seats.map((seat) => {
          const isSelected = seat.seat === selectedSeat;
          const isActing = awaitingSeats.has(seat.seat);
          const isHuman = humanSeat === seat.seat;

          let roleTag = "";
          let roleColor: string = theme.ink.muted;
          if (isGodSeat(seat)) {
            roleTag = ROLE_LABELS[seat.role];
            roleColor = theme.roles[seat.role];
          } else if (isHuman && humanRole) {
            roleTag = ROLE_LABELS[humanRole];
            roleColor = theme.roles[humanRole];
          } else if (teammateSet.has(seat.seat)) {
            roleTag = "狼队友";
            roleColor = theme.roles.werewolf;
          }

          const statusIcon = seat.alive ? GLYPH.alive : GLYPH.dead;
          const statusColor = seat.alive ? theme.accent.sage : theme.ink.faint;
          const displayLabel =
            seat.name.length > MAX_LABEL_LEN
              ? `${seat.name.slice(0, MAX_LABEL_LEN - 1)}…`
              : seat.name;

          return (
            <box
              key={seat.seat}
              flexDirection="column"
              flexShrink={0}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={isSelected ? theme.bg.elevated : undefined}
              onMouseDown={() => {
                onFocus?.();
                onSelectSeat?.(seat.seat);
              }}
            >
              <text>
                <span fg={isSelected ? theme.border.focus : theme.bg.panel}>
                  {isSelected ? GLYPH.bar : " "}
                </span>
                <span fg={statusColor}>{` ${statusIcon} `}</span>
                <span fg={seat.alive ? theme.ink.primary : theme.ink.muted}>
                  <strong>{`${seat.seat}号`}</strong>
                </span>
                {isHuman ? <span fg={theme.accent.gold}> 你</span> : null}
                {roleTag ? (
                  <span fg={seat.alive ? roleColor : theme.ink.muted}>
                    {`  ${roleTag}`}
                  </span>
                ) : (
                  <span fg={theme.ink.faint}>{"  未知"}</span>
                )}
                {isActing ? (
                  <span fg={theme.accent.slateBlue}>{`  ${GLYPH.thinking}`}</span>
                ) : null}
              </text>
              <text>
                <span fg={isSelected ? theme.border.focus : theme.bg.panel}>
                  {isSelected ? GLYPH.bar : " "}
                </span>
                <span fg={theme.ink.faint}>{"  "}</span>
                <span fg={seat.alive ? theme.ink.secondary : theme.ink.faint}>
                  {displayLabel}
                </span>
              </text>
            </box>
          );
        })}
      </scrollbox>
    </box>
  );
}
