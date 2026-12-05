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
  ROLE_LABELS,
  TOOL_LABELS,
} from "../format.ts";
import { GLYPH, useTheme } from "../theme.ts";

interface InspectorPanelProps {
  mode: "god" | "player";
  selectedSeat: SeatId;
  godSeat?: GodSeatInfo;
  playerSelf?: PlayerSelfInfo;
  events: GameEvent[];
  liveThought?: string;
  focused: boolean;
  onFocus?: () => void;
}

export function InspectorPanel({
  mode,
  selectedSeat,
  godSeat,
  playerSelf,
  events,
  liveThought,
  focused,
  onFocus,
}: InspectorPanelProps) {
  const { theme } = useTheme();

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
        width="100%"
        flexGrow={1}
        flexDirection="column"
        backgroundColor={theme.bg.panel}
        border={["top"]}
        borderColor={theme.border.subtle}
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
              <strong>我的底牌</strong>
            </span>
          </text>
          <text fg={theme.ink.muted}>{`${playerSelf.seat}号`}</text>
        </box>

        <box
          flexDirection="column"
          flexShrink={0}
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          paddingBottom={1}
          border={["bottom"]}
          borderColor={theme.border.subtle}
        >
          <text>
            <span fg={theme.roles[playerSelf.role]}>
              <strong>{ROLE_LABELS[playerSelf.role]}</strong>
            </span>
            <span fg={theme.ink.muted}>{`  ${CAMP_LABELS[playerSelf.camp]}`}</span>
          </text>
          <text>
            <span fg={theme.ink.muted}>状态  </span>
            <span fg={playerSelf.alive ? theme.accent.sage : theme.accent.crimson}>
              {playerSelf.alive ? "存活" : "已出局"}
            </span>
          </text>
          {playerSelf.wolfTeammates && playerSelf.wolfTeammates.length > 0 ? (
            <text>
              <span fg={theme.ink.muted}>同伙  </span>
              <span fg={theme.accent.crimson}>
                {playerSelf.wolfTeammates.map((s) => `${s}号`).join("、")}
              </span>
            </text>
          ) : null}
          {playerSelf.witchPotions ? (
            <text>
              <span fg={theme.ink.muted}>药水  </span>
              <span fg={theme.ink.primary}>
                {`解药:${playerSelf.witchPotions.antidote ? "有" : "无"}  毒药:${
                  playerSelf.witchPotions.poison ? "有" : "无"
                }`}
              </span>
            </text>
          ) : null}
        </box>

        <box flexShrink={0} paddingLeft={2} paddingTop={1}>
          <text fg={theme.ink.muted}>私有情报</text>
        </box>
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
          {privateEvents.length === 0 ? (
            <text fg={theme.ink.faint}>
              暂无私有情报。终局后自动解锁上帝视角。
            </text>
          ) : (
            privateEvents.map((ev) => {
              let line = "";
              if (ev.type === "seer_checked") {
                line = `D${ev.day} 验 ${ev.target}号 ${GLYPH.arrow} ${
                  ev.alignment === "werewolf" ? "查杀" : "金水"
                }`;
              } else if (ev.type === "witch_notified") {
                line =
                  ev.wolfTarget !== null
                    ? `D${ev.day} 刀口 ${ev.wolfTarget}号`
                    : `D${ev.day} 无人被刀`;
              } else if (ev.type === "witch_acted") {
                line = `D${ev.day} 用药 ${ev.decision}${ev.target ? ` ${ev.target}号` : ""}`;
              } else if (ev.type === "wolf_chat") {
                line = `D${ev.day} ${ev.seat}号: ${ev.message}`;
              } else if (ev.type === "wolf_kill_decided") {
                line = `D${ev.day} 狼刀锁定 ${ev.target}号`;
              }
              return (
                <text key={ev.seq} fg={theme.ink.secondary}>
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
      width="100%"
      flexGrow={1}
      flexDirection="column"
      backgroundColor={theme.bg.panel}
      border={["top"]}
      borderColor={theme.border.subtle}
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
            <strong>座位档案</strong>
          </span>
        </text>
        <text fg={theme.ink.muted}>{`${selectedSeat}号`}</text>
      </box>

      {godSeat ? (
        <box
          flexDirection="column"
          flexShrink={0}
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          paddingBottom={1}
          border={["bottom"]}
          borderColor={theme.border.subtle}
        >
          <text fg={theme.ink.primary}>
            <strong>{godSeat.name}</strong>
          </text>
          <text>
            <span fg={theme.roles[godSeat.role]}>
              <strong>{ROLE_LABELS[godSeat.role]}</strong>
            </span>
            <span fg={theme.ink.muted}>{`  ${CAMP_LABELS[godSeat.camp]}`}</span>
          </text>
          <text>
            <span fg={theme.ink.muted}>状态  </span>
            <span fg={godSeat.alive ? theme.accent.sage : theme.accent.crimson}>
              {godSeat.alive
                ? "存活"
                : `出局（${godSeat.deathCause ? DEATH_CAUSE_LABELS[godSeat.deathCause] : "未知"}${
                    godSeat.diedOnDay ? ` D${godSeat.diedOnDay}` : ""
                  }）`}
            </span>
          </text>
        </box>
      ) : null}

      <box flexShrink={0} paddingLeft={2} paddingTop={1}>
        <text fg={theme.ink.muted}>决策独白</text>
      </box>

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
        {thoughts.length === 0 && !liveThought ? (
          <text fg={theme.ink.faint}>暂无独白记录。</text>
        ) : null}

        {thoughts.map((t) => (
          <box
            key={t.seq}
            flexDirection="column"
            marginBottom={1}
            paddingLeft={1}
            border={["left"]}
            borderColor={theme.border.strong}
          >
            <text>
              <span fg={theme.accent.gold}>{`D${t.day}`}</span>
              <span fg={theme.ink.muted}>{`  ${TOOL_LABELS[t.tool]}`}</span>
            </text>
            <text fg={theme.ink.secondary}>{t.thought}</text>
          </box>
        ))}

        {liveThought ? (
          <box
            flexDirection="column"
            flexShrink={0}
            marginBottom={1}
            paddingLeft={1}
            border={["left"]}
            borderColor={theme.accent.slateBlue}
          >
            <text fg={theme.accent.slateBlue}>{`思考中 ${GLYPH.thinking}`}</text>
            <text fg={theme.ink.secondary}>{liveThought}</text>
          </box>
        ) : null}
      </scrollbox>
    </box>
  );
}
