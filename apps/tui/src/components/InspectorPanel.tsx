import type { ScrollBoxRenderable } from "@opentui/core";
import type {
  GameEvent,
  GodSeatInfo,
  PlayerSelfInfo,
  SeatId,
} from "@lupus/protocol";
import { useMemo, useRef } from "react";
import { DEFAULT_SCROLL_LINES } from "../config.ts";
import {
  CAMP_LABELS,
  DEATH_CAUSE_LABELS,
  extractSeatThoughts,
  ROLE_LABELS,
  TOOL_LABELS,
} from "../format.ts";
import { BLOCK_RAIL_CHARS, GLYPH, useTheme } from "../theme.ts";
import {
  createFixedScrollAccel,
  handleScrollBoxKeyDown,
  PaneHeader,
} from "./ui.tsx";

interface InspectorPanelProps {
  mode: "god" | "dead_spectator" | "player";
  selectedSeat: SeatId;
  godSeat?: GodSeatInfo;
  playerSelf?: PlayerSelfInfo;
  events: GameEvent[];
  liveThought?: string;
  spinnerFrame?: string;
  scrollLines?: number;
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
  spinnerFrame,
  scrollLines = DEFAULT_SCROLL_LINES,
  focused,
  onFocus,
}: InspectorPanelProps) {
  const { theme } = useTheme();
  const scrollRef = useRef<ScrollBoxRenderable | null>(null);
  const scrollAccel = useMemo(
    () => createFixedScrollAccel(scrollLines),
    [scrollLines],
  );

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
        onMouseDown={onFocus}
      >
        <PaneHeader
          title="我的底牌"
          focused={focused}
          right={
            <text>
              <span bg={theme.accentTint.gold} fg={theme.accent.gold}>
                <strong>{` ${playerSelf.seat}号 `}</strong>
              </span>
            </text>
          }
        />

        {/* Inset Role Identity Card (zero hairlines) */}
        <box
          flexDirection="column"
          flexShrink={0}
          marginLeft={1}
          marginRight={1}
          marginTop={1}
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={theme.bg.surface}
        >
          <text>
            <span
              bg={theme.roleTint[playerSelf.role]}
              fg={theme.roles[playerSelf.role]}
            >
              <strong>{` ${ROLE_LABELS[playerSelf.role]} `}</strong>
            </span>
            <span fg={theme.ink.muted}>{`  ${CAMP_LABELS[playerSelf.camp]}`}</span>
          </text>
          <text>
            <span fg={theme.ink.muted}>状态  </span>
            <span fg={playerSelf.alive ? theme.accent.sage : theme.accent.crimson}>
              {`${playerSelf.alive ? GLYPH.alive : GLYPH.dead} ${
                playerSelf.alive ? "存活" : "已出局"
              }`}
            </span>
          </text>
          {playerSelf.wolfTeammates && playerSelf.wolfTeammates.length > 0 ? (
            <text>
              <span fg={theme.ink.muted}>同伙  </span>
              {playerSelf.wolfTeammates.map((s) => (
                <span key={s}>
                  <span bg={theme.accentTint.crimson} fg={theme.accent.crimson}>
                    {` ${s}号 `}
                  </span>
                  <span>{" "}</span>
                </span>
              ))}
            </text>
          ) : null}
          {playerSelf.witchPotions ? (
            <text>
              <span fg={theme.ink.muted}>药水  </span>
              <span
                bg={
                  playerSelf.witchPotions.antidote
                    ? theme.accentTint.sage
                    : theme.bg.panel
                }
                fg={
                  playerSelf.witchPotions.antidote
                    ? theme.accent.sage
                    : theme.ink.faint
                }
              >
                {` 解药${playerSelf.witchPotions.antidote ? GLYPH.alive : GLYPH.dead} `}
              </span>
              <span>{" "}</span>
              <span
                bg={
                  playerSelf.witchPotions.poison
                    ? theme.accentTint.plum
                    : theme.bg.panel
                }
                fg={
                  playerSelf.witchPotions.poison
                    ? theme.accent.plum
                    : theme.ink.faint
                }
              >
                {` 毒药${playerSelf.witchPotions.poison ? GLYPH.alive : GLYPH.dead} `}
              </span>
            </text>
          ) : null}
        </box>

        <box flexShrink={0} paddingLeft={1} paddingTop={1}>
          <text>
            <span fg={theme.ink.faint}>{`${GLYPH.squareOpen} `}</span>
            <span fg={theme.ink.muted}>私有情报</span>
          </text>
        </box>
        <scrollbox
          ref={scrollRef}
          focused={focused}
          stickyScroll
          stickyStart="bottom"
          scrollAcceleration={scrollAccel}
          onKeyDown={(key) => handleScrollBoxKeyDown(key, scrollRef.current, scrollLines)}
          style={{
            flexGrow: 1,
            paddingLeft: 1,
            paddingRight: 1,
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
              暂无私有情报。出局后可查看全员身份，终局后解锁完整上帝视角。
            </text>
          ) : (
            privateEvents.map((ev) => {
              let detail = "";
              if (ev.type === "seer_checked") {
                detail = `验 ${ev.target}号 ${GLYPH.arrow} ${
                  ev.alignment === "werewolf" ? "查杀" : "金水"
                }`;
              } else if (ev.type === "witch_notified") {
                detail =
                  ev.wolfTarget !== null
                    ? `刀口 ${ev.wolfTarget}号`
                    : "无人被刀";
              } else if (ev.type === "witch_acted") {
                detail = `用药 ${ev.decision}${ev.target ? ` ${ev.target}号` : ""}`;
              } else if (ev.type === "wolf_chat") {
                detail = `${ev.seat}号: ${ev.message}`;
              } else if (ev.type === "wolf_kill_decided") {
                detail = `狼刀锁定 ${ev.target}号`;
              }
              return (
                <box
                  key={ev.seq}
                  marginBottom={1}
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={theme.bg.thoughtTint}
                >
                  <text>
                    <span bg={theme.bg.surface} fg={theme.accent.gold}>
                      {` D${ev.day} `}
                    </span>
                    <span fg={theme.ink.secondary}>{` ${detail}`}</span>
                  </text>
                </box>
              );
            })
          )}
        </scrollbox>
      </box>
    );
  }

  // God / Dead-Spectator View Inspector
  const hideThoughts = mode === "dead_spectator";
  const thoughts = hideThoughts ? [] : extractSeatThoughts(events, selectedSeat);
  const visibleLiveThought = hideThoughts ? undefined : liveThought;

  return (
    <box
      width="100%"
      flexGrow={1}
      flexDirection="column"
      backgroundColor={theme.bg.panel}
      onMouseDown={onFocus}
    >
      <PaneHeader
        title="座位档案"
        focused={focused}
        right={
          <text>
            <span bg={theme.bg.canvas} fg={theme.ink.primary}>
              <strong>{` ${selectedSeat}号 `}</strong>
            </span>
          </text>
        }
      />

      {/* Inset Seat Summary Block (zero hairlines) */}
      {godSeat ? (
        <box
          flexDirection="column"
          flexShrink={0}
          marginLeft={1}
          marginRight={1}
          marginTop={1}
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={theme.bg.surface}
        >
          <text fg={theme.ink.primary}>
            <strong>{godSeat.name}</strong>
            {playerSelf && godSeat.seat === playerSelf.seat ? (
              <>
                <span>{" "}</span>
                <span bg={theme.accentTint.gold} fg={theme.accent.gold}>
                  <strong>{" 你 "}</strong>
                </span>
              </>
            ) : null}
          </text>
          <text>
            <span
              bg={theme.roleTint[godSeat.role]}
              fg={theme.roles[godSeat.role]}
            >
              <strong>{` ${ROLE_LABELS[godSeat.role]} `}</strong>
            </span>
            <span fg={theme.ink.muted}>{`  ${CAMP_LABELS[godSeat.camp]}`}</span>
          </text>
          <text>
            <span fg={godSeat.alive ? theme.accent.sage : theme.accent.crimson}>
              {`${godSeat.alive ? GLYPH.alive : GLYPH.dead} ${
                godSeat.alive
                  ? "存活"
                  : `出局 · ${
                      godSeat.deathCause ? DEATH_CAUSE_LABELS[godSeat.deathCause] : "未知"
                    }${godSeat.diedOnDay ? ` D${godSeat.diedOnDay}` : ""}`
              }`}
            </span>
          </text>
          {playerSelf &&
          godSeat.seat === playerSelf.seat &&
          playerSelf.witchPotions ? (
            <text>
              <span fg={theme.ink.muted}>药水  </span>
              <span
                bg={
                  playerSelf.witchPotions.antidote
                    ? theme.accentTint.sage
                    : theme.bg.panel
                }
                fg={
                  playerSelf.witchPotions.antidote
                    ? theme.accent.sage
                    : theme.ink.faint
                }
              >
                {` 解药${playerSelf.witchPotions.antidote ? GLYPH.alive : GLYPH.dead} `}
              </span>
              <span>{" "}</span>
              <span
                bg={
                  playerSelf.witchPotions.poison
                    ? theme.accentTint.plum
                    : theme.bg.panel
                }
                fg={
                  playerSelf.witchPotions.poison
                    ? theme.accent.plum
                    : theme.ink.faint
                }
              >
                {` 毒药${playerSelf.witchPotions.poison ? GLYPH.alive : GLYPH.dead} `}
              </span>
            </text>
          ) : null}
        </box>
      ) : null}

      <box flexShrink={0} paddingLeft={1} paddingTop={1}>
        <text>
          <span fg={theme.ink.faint}>{`${GLYPH.squareOpen} `}</span>
          <span fg={theme.ink.muted}>决策独白</span>
        </text>
      </box>

      <scrollbox
        ref={scrollRef}
        focused={focused}
        stickyScroll
        stickyStart="bottom"
        scrollAcceleration={scrollAccel}
        onKeyDown={(key) => handleScrollBoxKeyDown(key, scrollRef.current, scrollLines)}
        style={{
          flexGrow: 1,
          paddingLeft: 1,
          paddingRight: 1,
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
        {hideThoughts ? (
          <text fg={theme.ink.faint}>
            出局观战模式已隐藏 AI 内心独白，终局后自动解锁。
          </text>
        ) : thoughts.length === 0 && !visibleLiveThought ? (
          <text fg={theme.ink.faint}>暂无独白记录。</text>
        ) : null}

        {thoughts.map((t) => (
          <box
            key={t.seq}
            flexDirection="column"
            marginBottom={1}
            paddingLeft={1}
            paddingRight={1}
            backgroundColor={theme.bg.thoughtTint}
            border={["left"]}
            borderColor={theme.border.strong}
            customBorderChars={BLOCK_RAIL_CHARS}
          >
            <text>
              <span bg={theme.bg.surface} fg={theme.accent.gold}>
                {` D${t.day} `}
              </span>
              <span fg={theme.ink.muted}>{` ${TOOL_LABELS[t.tool]}`}</span>
            </text>
            <text fg={theme.ink.secondary}>{t.thought}</text>
          </box>
        ))}

        {visibleLiveThought ? (
          <box
            flexDirection="column"
            flexShrink={0}
            marginBottom={1}
            paddingLeft={1}
            paddingRight={1}
            backgroundColor={theme.bg.nightTint}
            border={["left"]}
            borderColor={theme.accent.slateBlue}
            customBorderChars={BLOCK_RAIL_CHARS}
          >
            <text>
              <span bg={theme.accent.slateBlue} fg={theme.ink.inverse}>
                <strong>{` ${spinnerFrame ?? GLYPH.thinking} 思考中 `}</strong>
              </span>
            </text>
            <text fg={theme.ink.secondary}>{visibleLiveThought}</text>
          </box>
        ) : null}
      </scrollbox>
    </box>
  );
}
