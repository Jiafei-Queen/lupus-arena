import type { GodSeatInfo, PublicSeatInfo, SeatId } from "@lupus/protocol";
import { ROLE_LABELS } from "../format.ts";
import { GLYPH, useTheme } from "../theme.ts";
import { PaneHeader } from "./ui.tsx";

interface SeatListProps {
  seats: Array<PublicSeatInfo | GodSeatInfo>;
  selectedSeat: SeatId;
  awaitingSeats: Set<SeatId>;
  warningSeats?: Set<SeatId>;
  spinnerFrame?: string;
  humanSeat?: SeatId;
  humanRole?: GodSeatInfo["role"];
  wolfTeammates?: SeatId[];
  height?: number | `${number}%`;
  sidebarWidth?: number;
  focused: boolean;
  onSelectSeat?: (seat: SeatId) => void;
  onFocus?: () => void;
}

function isGodSeat(seat: PublicSeatInfo | GodSeatInfo): seat is GodSeatInfo {
  return "role" in seat;
}

export function SeatList({
  seats,
  selectedSeat,
  awaitingSeats,
  warningSeats,
  spinnerFrame,
  humanSeat,
  humanRole,
  wolfTeammates,
  height = "50%",
  sidebarWidth = 34,
  focused,
  onSelectSeat,
  onFocus,
}: SeatListProps) {
  const { theme } = useTheme();
  const teammateSet = new Set(wolfTeammates ?? []);
  const aliveCount = seats.filter((s) => s.alive).length;
  const maxLabelLen = Math.max(8, Math.round(sidebarWidth) - 8);

  return (
    <box
      width="100%"
      height={height}
      flexShrink={0}
      flexDirection="column"
      backgroundColor={theme.bg.panel}
      onMouseDown={onFocus}
    >
      <PaneHeader
        title="座位"
        focused={focused}
        right={
          <text>
            <span bg={theme.bg.canvas} fg={theme.ink.secondary}>
              {` ${aliveCount}/${seats.length} 存活 `}
            </span>
          </text>
        }
      />

      <scrollbox
        focused={false}
        style={{
          flexGrow: 1,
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
        {seats.map((seat) => {
          const isSelected = seat.seat === selectedSeat;
          const isActing = awaitingSeats.has(seat.seat);
          const hasWarning = warningSeats?.has(seat.seat) ?? false;
          const isHuman = humanSeat === seat.seat;

          let roleTag = "";
          let roleColor: string = theme.ink.muted;
          let roleBg: string = theme.bg.surface;
          if (isGodSeat(seat)) {
            roleTag = ROLE_LABELS[seat.role];
            roleColor = theme.roles[seat.role];
            roleBg = theme.roleTint[seat.role];
          } else if (isHuman && humanRole) {
            roleTag = ROLE_LABELS[humanRole];
            roleColor = theme.roles[humanRole];
            roleBg = theme.roleTint[humanRole];
          } else if (teammateSet.has(seat.seat)) {
            roleTag = "狼队友";
            roleColor = theme.roles.werewolf;
            roleBg = theme.roleTint.werewolf;
          }

          const statusIcon = seat.alive ? GLYPH.alive : GLYPH.dead;
          const statusColor = seat.alive ? theme.accent.sage : theme.ink.faint;
          const displayLabel =
            seat.name.length > maxLabelLen
              ? `${seat.name.slice(0, maxLabelLen - 1)}…`
              : seat.name;

          const barColor = isSelected
            ? focused
              ? theme.border.focus
              : theme.ink.muted
            : theme.bg.panel;

          return (
            <box
              key={seat.seat}
              flexDirection="column"
              flexShrink={0}
              paddingRight={1}
              backgroundColor={isSelected ? theme.bg.elevated : undefined}
              onMouseDown={() => {
                onFocus?.();
                onSelectSeat?.(seat.seat);
              }}
            >
              <text>
                <span fg={barColor}>{isSelected ? GLYPH.bar : " "}</span>
                <span fg={statusColor}>{` ${statusIcon} `}</span>
                <span fg={seat.alive ? theme.ink.primary : theme.ink.muted}>
                  <strong>{`${seat.seat}号`}</strong>
                </span>
                {isHuman ? (
                  <>
                    <span>{" "}</span>
                    <span bg={theme.accentTint.gold} fg={theme.accent.gold}>
                      <strong>{" 你 "}</strong>
                    </span>
                  </>
                ) : null}
                <span>{" "}</span>
                {roleTag ? (
                  seat.alive ? (
                    <span bg={roleBg} fg={roleColor}>
                      {` ${roleTag} `}
                    </span>
                  ) : (
                    <span fg={theme.ink.muted}>{` ${roleTag} `}</span>
                  )
                ) : (
                  <span fg={theme.ink.faint}>{" 未知 "}</span>
                )}
                {hasWarning ? (
                  <>
                    <span>{" "}</span>
                    <span bg={theme.accentTint.amber} fg={theme.accent.amber}>
                      <strong>{` ${GLYPH.warn} `}</strong>
                    </span>
                  </>
                ) : isActing ? (
                  <>
                    <span>{" "}</span>
                    <span bg={theme.accent.slateBlue} fg={theme.ink.inverse}>
                      <strong>
                        {sidebarWidth >= 28
                          ? ` ${spinnerFrame ?? GLYPH.thinking} 思考中 `
                          : ` ${spinnerFrame ?? GLYPH.thinking} `}
                      </strong>
                    </span>
                  </>
                ) : null}
              </text>
              <text>
                <span fg={barColor}>{isSelected ? GLYPH.bar : " "}</span>
                <span fg={theme.ink.faint}>{"   "}</span>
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
