import type { GodSeatInfo, PublicSeatInfo, SeatId } from "@lupus/protocol";
import { ROLE_COLORS, ROLE_LABELS } from "../format.ts";

interface SeatListProps {
  seats: Array<PublicSeatInfo | GodSeatInfo>;
  selectedSeat: SeatId;
  awaitingSeats: Set<SeatId>;
  humanSeat?: SeatId;
  humanRole?: GodSeatInfo["role"];
  wolfTeammates?: SeatId[];
  focused: boolean;
}

function isGodSeat(seat: PublicSeatInfo | GodSeatInfo): seat is GodSeatInfo {
  return "role" in seat;
}

export function SeatList({
  seats,
  selectedSeat,
  awaitingSeats,
  humanSeat,
  humanRole,
  wolfTeammates,
  focused,
}: SeatListProps) {
  const teammateSet = new Set(wolfTeammates ?? []);

  return (
    <box
      border
      borderColor={focused ? "#7aa2f7" : "#414868"}
      title="玩家座位"
      width={24}
      flexShrink={0}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      {seats.map((seat) => {
        const isSelected = seat.seat === selectedSeat;
        const isActing = awaitingSeats.has(seat.seat);
        const isHuman = humanSeat === seat.seat;

        let roleTag = "";
        let roleColor = "#565f89";
        if (isGodSeat(seat)) {
          roleTag = ROLE_LABELS[seat.role];
          roleColor = ROLE_COLORS[seat.role];
        } else if (isHuman && humanRole) {
          roleTag = ROLE_LABELS[humanRole];
          roleColor = ROLE_COLORS[humanRole];
        } else if (teammateSet.has(seat.seat)) {
          roleTag = "狼队友";
          roleColor = ROLE_COLORS.werewolf;
        }

        const statusIcon = seat.alive ? "●" : "✕";
        const statusColor = seat.alive ? "#9ece6a" : "#565f89";
        const shortName =
          seat.name.length > 11 ? `${seat.name.slice(0, 10)}…` : seat.name;

        return (
          <box
            key={seat.seat}
            flexDirection="column"
            flexShrink={0}
            backgroundColor={isSelected ? "#292e42" : undefined}
          >
            <text>
              <span fg={isSelected ? "#7aa2f7" : "#565f89"}>
                {isSelected ? "▸" : " "}
              </span>
              <span fg={statusColor}>{statusIcon} </span>
              <span fg={seat.alive ? "#c0caf5" : "#565f89"}>
                {`${seat.seat}号 ${shortName}`}
              </span>
              {isHuman ? <span fg="#e0af68"> (你)</span> : null}
            </text>
            <text>
              <span fg="#565f89">{"   "}</span>
              {roleTag ? (
                <span fg={roleColor}>{`[${roleTag}] `}</span>
              ) : (
                <span fg="#565f89">[未知] </span>
              )}
              {isActing ? <span fg="#e0af68">⚡思考中</span> : null}
              {!seat.alive ? <span fg="#565f89">已出局</span> : null}
            </text>
          </box>
        );
      })}
    </box>
  );
}
