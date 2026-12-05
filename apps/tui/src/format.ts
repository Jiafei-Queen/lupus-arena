import type {
  Camp,
  DeathCause,
  GameEvent,
  GodSeatInfo,
  PendingStep,
  Phase,
  PublicPhase,
  PublicSeatInfo,
  Role,
  SeatId,
  ToolName,
} from "@lupus/protocol";
import { DEFAULT_THEME, GLYPH, ROLE_COLORS, type ThemePalette } from "./theme.ts";

export { ROLE_COLORS };

export const ROLE_LABELS: Record<Role, string> = {
  werewolf: "狼人",
  villager: "村民",
  seer: "预言家",
  witch: "女巫",
  hunter: "猎人",
};

export const CAMP_LABELS: Record<Camp, string> = {
  werewolves: "狼人阵营",
  villagers: "好人阵营",
};

export const DEATH_CAUSE_LABELS: Record<DeathCause, string> = {
  wolf_kill: "狼刀",
  witch_poison: "毒杀",
  day_exile: "放逐",
  hunter_shoot: "枪杀",
};

export const PHASE_LABELS: Record<Phase | PublicPhase, string> = {
  Setup: "准备中",
  Night: "夜晚",
  Night_WolfChat: "夜晚 / 狼人密谈",
  Night_WolfKill: "夜晚 / 狼人行凶",
  Night_Seer: "夜晚 / 预言家查验",
  Night_Witch: "夜晚 / 女巫行动",
  Dawn_Hunter: "天亮 / 猎人开枪",
  Dawn_LastWords: "首夜遗言",
  Day_Discuss: "白天讨论",
  Day_Vote: "放逐投票",
  Day_PK_Discuss: "PK 发言",
  Day_PK_Vote: "PK 投票",
  Day_LastWords: "放逐遗言",
  Day_Hunter: "猎人开枪",
  GameOver: "终局",
};

export const TOOL_LABELS: Record<ToolName, string> = {
  wolf_chat: "狼人密谈",
  wolf_kill: "狼人刀人",
  seer_check: "预言家查验",
  witch_act: "女巫用药",
  hunter_shoot: "猎人开枪",
  day_speak: "白天发言",
  cast_vote: "投票放逐",
  last_words: "发表遗言",
};

export type EventCategory =
  | "divider"
  | "speech"
  | "thought"
  | "decision"
  | "detail"
  | "error";

export type SpeechTone = "public" | "wolf" | "last_words" | "pk";

export type DividerTone =
  | "night"
  | "day"
  | "victory_villagers"
  | "victory_wolves";

export interface FormattedEvent {
  seq: number;
  day: number;
  category: EventCategory;
  tag: string;
  tagColor: string;
  tagBg?: string;
  actorSeat?: SeatId;
  body: string;
  bodyColor?: string;
  accentColor?: string;
  glyph?: string;
  speechTone?: SpeechTone;
  dividerTone?: DividerTone;
  isPrivate?: boolean;
}

export function formatEvent(
  event: GameEvent,
  theme: ThemePalette = DEFAULT_THEME,
): FormattedEvent | null {
  switch (event.type) {
    case "game_started":
      return {
        seq: event.seq,
        day: event.day,
        category: "detail",
        tag: "开局",
        tagColor: theme.ink.muted,
        body: `对局开始 (${event.presetId}，共 ${event.seatCount} 人)`,
      };

    case "role_assigned":
      return {
        seq: event.seq,
        day: event.day,
        category: "detail",
        tag: "身份",
        tagColor: theme.roles[event.role],
        actorSeat: event.seat,
        body: `${event.seat}号 ${ROLE_LABELS[event.role]}${
          event.wolfTeammates && event.wolfTeammates.length > 0
            ? `（同伙：${event.wolfTeammates.map((s) => `${s}号`).join("、")}）`
            : ""
        }`,
        isPrivate: true,
      };

    case "phase_changed":
      return null;

    case "night_started":
      return {
        seq: event.seq,
        day: event.day,
        category: "divider",
        dividerTone: "night",
        glyph: GLYPH.night,
        tag: `第 ${event.day} 夜`,
        tagColor: theme.accent.slateBlue,
        body: "天黑请闭眼",
        accentColor: theme.accent.slateBlue,
      };

    case "wolf_chat":
      return {
        seq: event.seq,
        day: event.day,
        category: "speech",
        speechTone: "wolf",
        tag: "狼队密谈",
        tagColor: theme.accent.crimson,
        tagBg: theme.accentTint.crimson,
        accentColor: theme.accent.crimson,
        actorSeat: event.seat,
        body: event.message,
        bodyColor: theme.ink.wolfBody,
        isPrivate: true,
      };

    case "wolf_kill_vote":
      return {
        seq: event.seq,
        day: event.day,
        category: "detail",
        tag: "狼刀票",
        tagColor: theme.accent.crimson,
        actorSeat: event.seat,
        body: `${event.seat}号 提议刀 ${event.target}号`,
        isPrivate: true,
      };

    case "wolf_kill_decided":
      return {
        seq: event.seq,
        day: event.day,
        category: "decision",
        glyph: GLYPH.diamond,
        tag: "狼刀锁定",
        tagColor: theme.accent.crimson,
        tagBg: theme.accentTint.crimson,
        body: `袭击 ${event.target}号${event.tied ? "（平票随机）" : ""}`,
        bodyColor: theme.ink.primary,
        isPrivate: true,
      };

    case "seer_checked":
      return {
        seq: event.seq,
        day: event.day,
        category: "decision",
        glyph: GLYPH.target,
        tag: "预言家查验",
        tagColor: theme.accent.slateBlue,
        tagBg: theme.accentTint.slateBlue,
        actorSeat: event.seat,
        body: `${event.seat}号 查验 ${event.target}号 ${GLYPH.arrow} ${
          event.alignment === "werewolf" ? "狼人（查杀）" : "好人（金水）"
        }`,
        bodyColor:
          event.alignment === "werewolf"
            ? theme.accent.crimson
            : theme.accent.sage,
        isPrivate: true,
      };

    case "witch_notified":
      return {
        seq: event.seq,
        day: event.day,
        category: "detail",
        tag: "女巫视野",
        tagColor: theme.accent.plum,
        actorSeat: event.seat,
        body:
          event.wolfTarget !== null
            ? `刀口 ${event.wolfTarget}号（解药:${event.hasAntidote ? "有" : "无"} / 毒药:${event.hasPoison ? "有" : "无"}）`
            : `无人被刀（解药:${event.hasAntidote ? "有" : "无"} / 毒药:${event.hasPoison ? "有" : "无"}）`,
        isPrivate: true,
      };

    case "witch_acted": {
      const desc =
        event.decision === "save"
          ? `使用解药救活 ${event.target ?? ""}号`
          : event.decision === "poison"
            ? `使用毒药毒杀 ${event.target ?? ""}号`
            : "不使用药水";
      return {
        seq: event.seq,
        day: event.day,
        category: "decision",
        glyph: GLYPH.diamondOpen,
        tag: "女巫行动",
        tagColor: theme.accent.plum,
        tagBg: theme.accentTint.plum,
        actorSeat: event.seat,
        body: `${event.seat}号 ${desc}`,
        bodyColor: theme.ink.primary,
        isPrivate: true,
      };
    }

    case "dawn_announced":
      return {
        seq: event.seq,
        day: event.day,
        category: "divider",
        dividerTone: "day",
        glyph: GLYPH.day,
        tag: `第 ${event.day} 天`,
        tagColor: theme.accent.gold,
        accentColor: theme.accent.gold,
        body: event.peaceful
          ? "天亮了，昨晚平安夜"
          : `天亮了，昨晚出局：${event.deaths.map((s) => `${s}号`).join("、")}`,
      };

    case "player_died":
      return {
        seq: event.seq,
        day: event.day,
        category: "decision",
        glyph: GLYPH.dead,
        tag: "出局",
        tagColor: theme.accent.crimson,
        tagBg: theme.accentTint.crimson,
        actorSeat: event.seat,
        body: `${event.seat}号 死亡（${DEATH_CAUSE_LABELS[event.cause]}）`,
        bodyColor: theme.accent.crimson,
      };

    case "hunter_shot":
      return {
        seq: event.seq,
        day: event.day,
        category: "decision",
        glyph: GLYPH.target,
        tag: "猎人开枪",
        tagColor: theme.accent.gold,
        tagBg: theme.accentTint.gold,
        actorSeat: event.seat,
        body:
          event.target !== null
            ? `${event.seat}号 亮牌猎人，带走 ${event.target}号`
            : `${event.seat}号 亮牌猎人，选择压枪`,
        bodyColor: theme.accent.gold,
      };

    case "last_words":
      return {
        seq: event.seq,
        day: event.day,
        category: "speech",
        speechTone: "last_words",
        tag: "遗言",
        tagColor: theme.accent.plum,
        tagBg: theme.accentTint.plum,
        accentColor: theme.accent.plum,
        actorSeat: event.seat,
        body: event.message,
        bodyColor: theme.ink.lastWordsBody,
      };

    case "day_speech":
      return {
        seq: event.seq,
        day: event.day,
        category: "speech",
        speechTone: event.isPK ? "pk" : "public",
        tag: event.isPK ? "PK 发言" : "",
        tagColor: event.isPK ? theme.accent.amber : theme.ink.muted,
        tagBg: event.isPK ? theme.accentTint.amber : undefined,
        accentColor: event.isPK ? theme.accent.amber : theme.border.strong,
        actorSeat: event.seat,
        body: event.message,
        bodyColor: theme.ink.primary,
      };

    case "vote_cast":
      return {
        seq: event.seq,
        day: event.day,
        category: "detail",
        tag: event.isPK ? "PK票" : "投票",
        tagColor: theme.accent.slateBlue,
        actorSeat: event.seat,
        body: `${event.seat}号 ${GLYPH.arrow} ${
          event.target !== null ? `${event.target}号` : "弃票"
        }`,
      };

    case "vote_result": {
      const tallyStr = Object.entries(event.tally)
        .map(([seat, count]) => `${seat}号:${count}`)
        .join("  ");
      let outcomeStr = "平安日，无人出局";
      if (event.outcome === "exile" && event.exiledSeat !== undefined) {
        outcomeStr = `${event.exiledSeat}号 被放逐出局`;
      } else if (event.outcome === "pk" && event.pkCandidates) {
        outcomeStr = `平票进入 PK：${event.pkCandidates.map((s) => `${s}号`).join("、")}`;
      }
      const parts: string[] = [];
      if (tallyStr) parts.push(tallyStr);
      if (event.outcome === "peaceful" && event.requiredVotes !== undefined) {
        parts.push(`需 ≥${event.requiredVotes} 票`);
      }
      const suffix = parts.length > 0 ? `（${parts.join(" · ")}）` : "";
      return {
        seq: event.seq,
        day: event.day,
        category: "decision",
        glyph: GLYPH.diamond,
        tag: "计票结果",
        tagColor: theme.accent.gold,
        tagBg: theme.accentTint.gold,
        body: `${outcomeStr}${suffix}`,
        bodyColor: theme.ink.primary,
      };
    }

    case "player_thought":
      return {
        seq: event.seq,
        day: event.day,
        category: "thought",
        tag: TOOL_LABELS[event.tool],
        tagColor: theme.ink.muted,
        accentColor: theme.border.strong,
        actorSeat: event.seat,
        body: event.thought,
        bodyColor: theme.ink.secondary,
        isPrivate: true,
      };

    case "audit_log": {
      const isErr = event.level === "error";
      const isWarn = event.level === "warn";
      return {
        seq: event.seq,
        day: event.day,
        category: isErr ? "error" : "detail",
        glyph: isErr || isWarn ? GLYPH.warn : undefined,
        tag: isErr ? "错误" : isWarn ? "警告" : "审计",
        tagColor: isErr
          ? theme.accent.crimson
          : isWarn
            ? theme.accent.amber
            : theme.ink.muted,
        actorSeat: event.seat,
        body: `${event.seat ? `${event.seat}号 ` : ""}${event.code}: ${event.message}`,
        bodyColor: isErr ? theme.accent.crimson : theme.ink.muted,
        isPrivate: true,
      };
    }

    case "game_over":
      return {
        seq: event.seq,
        day: event.day,
        category: "divider",
        dividerTone:
          event.winner === "villagers" ? "victory_villagers" : "victory_wolves",
        glyph: GLYPH.diamond,
        tag: "终局",
        tagColor:
          event.winner === "villagers"
            ? theme.accent.sage
            : theme.accent.crimson,
        accentColor:
          event.winner === "villagers"
            ? theme.accent.sage
            : theme.accent.crimson,
        body: `${CAMP_LABELS[event.winner]}胜利 — ${event.reason}`,
      };
  }
}

export function extractSeatThoughts(
  events: GameEvent[],
  seat: SeatId,
): Array<{ seq: number; day: number; tool: ToolName; thought: string }> {
  const result: Array<{
    seq: number;
    day: number;
    tool: ToolName;
    thought: string;
  }> = [];
  for (const ev of events) {
    if (ev.type === "player_thought" && ev.seat === seat) {
      result.push({
        seq: ev.seq,
        day: ev.day,
        tool: ev.tool,
        thought: ev.thought,
      });
    }
  }
  return result;
}

export interface ConnectionWarningLogItem {
  id: string;
  seat: SeatId;
  model: string;
  attempt: number;
  maxAttempts: number;
  maxRetries: number;
  willRetry: boolean;
  error: string;
  timestamp: string;
  time: string;
}

export const MAX_CONNECTION_WARNING_LOGS = 8;

let warningSeq = 0;

export function formatWarningTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function appendConnectionWarning(
  prev: ConnectionWarningLogItem[],
  warning: Omit<ConnectionWarningLogItem, "id" | "time">,
  maxItems: number = MAX_CONNECTION_WARNING_LOGS,
): ConnectionWarningLogItem[] {
  warningSeq++;
  const item: ConnectionWarningLogItem = {
    ...warning,
    id: `${warning.seat}-${warning.attempt}-${warningSeq}`,
    time: formatWarningTime(warning.timestamp),
  };
  const next = [...prev, item];
  return next.length > maxItems ? next.slice(next.length - maxItems) : next;
}

export function clearConnectionWarningsForSeat(
  prev: ConnectionWarningLogItem[],
  seat: SeatId,
): ConnectionWarningLogItem[] {
  if (!prev.some((w) => w.seat === seat)) return prev;
  return prev.filter((w) => w.seat !== seat);
}

export const SPINNER_FRAMES = [
  "⠋",
  "⠙",
  "⠹",
  "⠸",
  "⠼",
  "⠴",
  "⠦",
  "⠧",
  "⠇",
  "⠏",
] as const;

export function formatElapsedSeconds(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m${String(secs).padStart(2, "0")}s`;
}

export interface RunningActivitySummary {
  /** Short badge label for compact headers (e.g. "3号思考中", "夜晚行动中"). */
  badge: string;
  /** Descriptive status line for the live activity card in EventFeed. */
  detail: string;
  /** Seats safe to highlight as active in SeatList under the current perspective. */
  visibleSeats: SeatId[];
}

export function formatRunningActivity(options: {
  pendingStep: PendingStep | null;
  displayPhase: Phase | PublicPhase;
  useGodPerspective: boolean;
  seats: Array<PublicSeatInfo | GodSeatInfo>;
}): RunningActivitySummary {
  const { pendingStep, displayPhase, useGodPerspective, seats } = options;

  if (!useGodPerspective) {
    if (displayPhase === "Night") {
      return {
        badge: "夜晚行动中",
        detail: "夜晚行动进行中，等待各方完成决策...",
        visibleSeats: [],
      };
    }
    if (displayPhase === "Dawn_Hunter" || displayPhase === "Day_Hunter") {
      return {
        badge: "猎人行动中",
        detail: "等待猎人决定是否开枪...",
        visibleSeats: [],
      };
    }
    if (displayPhase === "Day_Vote" || displayPhase === "Day_PK_Vote") {
      return {
        badge: "投票进行中",
        detail: "投票进行中，等待其他玩家完成投票...",
        visibleSeats: [],
      };
    }
    if (
      pendingStep &&
      pendingStep.actions.length === 1 &&
      (pendingStep.actions[0]!.tool === "day_speak" ||
        pendingStep.actions[0]!.tool === "last_words")
    ) {
      const action = pendingStep.actions[0]!;
      const actionLabel =
        action.tool === "last_words"
          ? "发表遗言"
          : displayPhase === "Day_PK_Discuss"
            ? "PK 发言"
            : "白天发言";
      return {
        badge: `${action.seat}号思考中`,
        detail: `等待 ${action.seat}号 进行「${actionLabel}」...`,
        visibleSeats: [action.seat],
      };
    }
    return {
      badge: "推进中",
      detail: `正在推进「${PHASE_LABELS[displayPhase]}」...`,
      visibleSeats: [],
    };
  }

  // God / Spectator perspective: safe to reveal exact acting seats and tools
  if (!pendingStep || pendingStep.actions.length === 0) {
    return {
      badge: "推进中",
      detail: `正在推进「${PHASE_LABELS[displayPhase]}」...`,
      visibleSeats: [],
    };
  }

  const actingSeats = pendingStep.actions.map((a) => a.seat);
  if (pendingStep.actions.length === 1) {
    const action = pendingStep.actions[0]!;
    const seatInfo = seats.find((s) => s.seat === action.seat);
    const roleSuffix =
      seatInfo && "role" in seatInfo ? `（${ROLE_LABELS[seatInfo.role]}）` : "";
    const toolLabel = TOOL_LABELS[action.tool];
    return {
      badge: `${action.seat}号思考中`,
      detail: `等待 ${action.seat}号${roleSuffix} 进行「${toolLabel}」...`,
      visibleSeats: actingSeats,
    };
  }

  const primaryTool = pendingStep.actions[0]!.tool;
  const toolLabel = TOOL_LABELS[primaryTool];
  const seatSummary =
    actingSeats.length <= 3
      ? actingSeats.map((s) => `${s}号`).join("、")
      : `${actingSeats.length} 位玩家`;
  return {
    badge: `${toolLabel}中(${actingSeats.length})`,
    detail: `等待 ${seatSummary} 进行「${toolLabel}」...`,
    visibleSeats: actingSeats,
  };
}
