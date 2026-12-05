import type {
  GameEvent,
  GodSeatInfo,
  PlayerSelfInfo,
  SeatId,
} from "@lupus/protocol";
import {
  CAMP_LABELS,
  DEATH_CAUSE_LABELS,
  extractSeatThoughts,
  ROLE_COLORS,
  ROLE_LABELS,
  TOOL_LABELS,
} from "../format.ts";

interface InspectorPanelProps {
  mode: "god" | "player";
  selectedSeat: SeatId;
  godSeat?: GodSeatInfo;
  playerSelf?: PlayerSelfInfo;
  events: GameEvent[];
  liveThought?: string;
  focused: boolean;
}

export function InspectorPanel({
  mode,
  selectedSeat,
  godSeat,
  playerSelf,
  events,
  liveThought,
  focused,
}: InspectorPanelProps) {
  if (mode === "player" && playerSelf) {
    const privateEvents = events.filter(
      (ev) =>
        ev.type === "seer_checked" ||
        ev.type === "witch_notified" ||
        ev.type === "witch_acted" ||
        ev.type === "wolf_chat" ||
        ev.type === "wolf_kill_decided",
    );

    return (
      <box
        border
        borderColor={focused ? "#7aa2f7" : "#414868"}
        title="我的底牌与情报"
        width={30}
        flexShrink={0}
        flexDirection="column"
        paddingLeft={1}
        paddingRight={1}
      >
        <box flexDirection="column" flexShrink={0} marginBottom={1}>
          <text>
            <span fg="#a9b1d6">座位：</span>
            <span fg="#c0caf5">{`${playerSelf.seat}号 (${playerSelf.name})`}</span>
          </text>
          <text>
            <span fg="#a9b1d6">身份：</span>
            <span fg={ROLE_COLORS[playerSelf.role]}>
              <strong>{ROLE_LABELS[playerSelf.role]}</strong>
            </span>
            <span fg="#565f89">{` · ${CAMP_LABELS[playerSelf.camp]}`}</span>
          </text>
          <text>
            <span fg="#a9b1d6">状态：</span>
            <span fg={playerSelf.alive ? "#9ece6a" : "#f7768e"}>
              {playerSelf.alive ? "存活" : "已出局"}
            </span>
          </text>
          {playerSelf.wolfTeammates && playerSelf.wolfTeammates.length > 0 ? (
            <text>
              <span fg="#f7768e">狼队友：</span>
              <span fg="#c0caf5">
                {playerSelf.wolfTeammates.map((s) => `${s}号`).join("、")}
              </span>
            </text>
          ) : null}
          {playerSelf.witchPotions ? (
            <text>
              <span fg="#bb9af7">药水：</span>
              <span fg="#c0caf5">
                {`解药(${playerSelf.witchPotions.antidote ? "有" : "无"}) / 毒药(${
                  playerSelf.witchPotions.poison ? "有" : "无"
                })`}
              </span>
            </text>
          ) : null}
        </box>

        <box flexShrink={0} height={1}>
          <text fg="#7aa2f7">
            <strong>── 私有情报 ──</strong>
          </text>
        </box>
        <scrollbox
          focused={focused}
          stickyScroll
          stickyStart="bottom"
          style={{ flexGrow: 1 }}
        >
          {privateEvents.length === 0 ? (
            <text fg="#565f89">暂无私有情报。游戏结束后将自动解锁上帝视角复盘。</text>
          ) : (
            privateEvents.map((ev) => {
              let line = "";
              if (ev.type === "seer_checked") {
                line = `D${ev.day} 验 ${ev.target}号 → ${
                  ev.alignment === "werewolf" ? "查杀(狼)" : "金水(好)"
                }`;
              } else if (ev.type === "witch_notified") {
                line =
                  ev.wolfTarget !== null
                    ? `D${ev.day} 刀口：${ev.wolfTarget}号`
                    : `D${ev.day} 无人被刀`;
              } else if (ev.type === "witch_acted") {
                line = `D${ev.day} 用药：${ev.decision}${ev.target ? ` ${ev.target}号` : ""}`;
              } else if (ev.type === "wolf_chat") {
                line = `D${ev.day} [${ev.seat}号] ${ev.message}`;
              } else if (ev.type === "wolf_kill_decided") {
                line = `D${ev.day} 狼刀锁定 ${ev.target}号`;
              }
              return (
                <text key={ev.seq} fg="#a9b1d6">
                  {line}
                </text>
              );
            })
          )}
        </scrollbox>
      </box>
    );
  }

  // God View Inspector
  const thoughts = extractSeatThoughts(events, selectedSeat);

  return (
    <box
      border
      borderColor={focused ? "#7aa2f7" : "#414868"}
      title={`上帝透视 · ${selectedSeat}号`}
      width={32}
      flexShrink={0}
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
    >
      {godSeat ? (
        <box flexDirection="column" flexShrink={0} marginBottom={1}>
          <text>
            <span fg="#c0caf5">
              <strong>{`${godSeat.seat}号 ${godSeat.name}`}</strong>
            </span>
          </text>
          <text>
            <span fg={ROLE_COLORS[godSeat.role]}>
              <strong>{ROLE_LABELS[godSeat.role]}</strong>
            </span>
            <span fg="#565f89">{` · ${CAMP_LABELS[godSeat.camp]} · `}</span>
            <span fg={godSeat.alive ? "#9ece6a" : "#f7768e"}>
              {godSeat.alive
                ? "存活"
                : `出局(${godSeat.deathCause ? DEATH_CAUSE_LABELS[godSeat.deathCause] : "未知"}${
                    godSeat.diedOnDay ? ` D${godSeat.diedOnDay}` : ""
                  })`}
            </span>
          </text>
        </box>
      ) : null}

      <box flexShrink={0} height={1}>
        <text fg="#7aa2f7">
          <strong>── 决策思路 (Output) ──</strong>
        </text>
      </box>

      <scrollbox
        focused={focused}
        stickyScroll
        stickyStart="bottom"
        style={{ flexGrow: 1 }}
      >
        {thoughts.length === 0 && !liveThought ? (
          <text fg="#565f89">该座位暂无思路记录。</text>
        ) : null}

        {thoughts.map((t) => (
          <box key={t.seq} flexDirection="column" marginBottom={1}>
            <text fg="#e0af68">{`[D${t.day} · ${TOOL_LABELS[t.tool]}]`}</text>
            <text fg="#c0caf5">{t.thought}</text>
          </box>
        ))}

        {liveThought ? (
          <box flexDirection="column" flexShrink={0} marginBottom={1}>
            <text fg="#7dcfff">⚡ 正在思考...</text>
            <text fg="#a9b1d6">{liveThought}</text>
          </box>
        ) : null}
      </scrollbox>
    </box>
  );
}
