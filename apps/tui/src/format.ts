import type {
  Camp,
  DeathCause,
  GameEvent,
  Phase,
  PublicPhase,
  Role,
  SeatId,
  ToolName,
} from "@lupus/protocol";

export const ROLE_LABELS: Record<Role, string> = {
  werewolf: "狼人",
  villager: "村民",
  seer: "预言家",
  witch: "女巫",
  hunter: "猎人",
};

export const ROLE_COLORS: Record<Role, string> = {
  werewolf: "#f7768e",
  villager: "#9ece6a",
  seer: "#7aa2f7",
  witch: "#bb9af7",
  hunter: "#e0af68",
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
  Night: "🌙 夜晚",
  Night_WolfChat: "🌙 夜晚 · 狼人密谈",
  Night_WolfKill: "🌙 夜晚 · 狼人行凶",
  Night_Seer: "🌙 夜晚 · 预言家查验",
  Night_Witch: "🌙 夜晚 · 女巫行动",
  Dawn_Hunter: "🔫 天亮 · 猎人开枪",
  Dawn_LastWords: "🕯️ 首夜遗言",
  Day_Discuss: "💬 白天讨论",
  Day_Vote: "🗳️ 放逐投票",
  Day_PK_Discuss: "⚔️ PK 发言",
  Day_PK_Vote: "⚔️ PK 投票",
  Day_LastWords: "🕯️ 放逐遗言",
  Day_Hunter: "🔫 猎人开枪",
  GameOver: "🏁 游戏结束",
};

export const TOOL_LABELS: Record<ToolName, string> = {
  wolf_chat: "狼人密谈",
  wolf_kill: "狼人投票刀人",
  seer_check: "预言家查验",
  witch_act: "女巫用药",
  hunter_shoot: "猎人开枪",
  day_speak: "白天发言",
  cast_vote: "投票放逐",
  last_words: "发表遗言",
};

export interface FormattedEvent {
  seq: number;
  day: number;
  tag: string;
  tagColor: string;
  body: string;
  bodyColor?: string;
  isPrivate?: boolean;
  isThought?: boolean;
}

export function formatEvent(event: GameEvent): FormattedEvent | null {
  switch (event.type) {
    case "game_started":
      return {
        seq: event.seq,
        day: event.day,
        tag: "开局",
        tagColor: "#7dcfff",
        body: `对局开始 (${event.presetId}，共 ${event.seatCount} 人)`,
      };

    case "role_assigned":
      return {
        seq: event.seq,
        day: event.day,
        tag: "身份",
        tagColor: ROLE_COLORS[event.role],
        body: `${event.seat}号 身份：${ROLE_LABELS[event.role]}${
          event.wolfTeammates && event.wolfTeammates.length > 0
            ? `（狼队友：${event.wolfTeammates.map((s) => `${s}号`).join("、")}）`
            : ""
        }`,
        isPrivate: true,
      };

    case "phase_changed":
      // Keep event feed clean: skip noisy internal phase transitions except major milestones
      return null;

    case "night_started":
      return {
        seq: event.seq,
        day: event.day,
        tag: `第${event.day}夜`,
        tagColor: "#7aa2f7",
        body: "天黑请闭眼。",
        bodyColor: "#a9b1d6",
      };

    case "wolf_chat":
      return {
        seq: event.seq,
        day: event.day,
        tag: "狼密谈",
        tagColor: "#f7768e",
        body: `[${event.seat}号] ${event.message}`,
        isPrivate: true,
      };

    case "wolf_kill_vote":
      return {
        seq: event.seq,
        day: event.day,
        tag: "狼刀票",
        tagColor: "#f7768e",
        body: `${event.seat}号 提议刀 ${event.target}号`,
        isPrivate: true,
      };

    case "wolf_kill_decided":
      return {
        seq: event.seq,
        day: event.day,
        tag: "狼刀定",
        tagColor: "#ff5555",
        body: `狼人最终袭击目标：${event.target}号${event.tied ? "（平票随机）" : ""}`,
        isPrivate: true,
      };

    case "seer_checked":
      return {
        seq: event.seq,
        day: event.day,
        tag: "预言家",
        tagColor: "#7aa2f7",
        body: `${event.seat}号 查验了 ${event.target}号 → ${
          event.alignment === "werewolf" ? "狼人 (查杀)" : "好人 (金水)"
        }`,
        isPrivate: true,
      };

    case "witch_notified":
      return {
        seq: event.seq,
        day: event.day,
        tag: "女巫",
        tagColor: "#bb9af7",
        body:
          event.wolfTarget !== null
            ? `昨晚 ${event.wolfTarget}号 被狼人袭击（解药:${event.hasAntidote ? "有" : "无"} / 毒药:${event.hasPoison ? "有" : "无"}）`
            : `昨晚无人被袭击（解药:${event.hasAntidote ? "有" : "无"} / 毒药:${event.hasPoison ? "有" : "无"}）`,
        isPrivate: true,
      };

    case "witch_acted": {
      const desc =
        event.decision === "save"
          ? `使用解药救活 ${event.target ?? ""}号`
          : event.decision === "poison"
            ? `使用毒药毒杀 ${event.target ?? ""}号`
            : "选择不使用药水";
      return {
        seq: event.seq,
        day: event.day,
        tag: "女巫",
        tagColor: "#bb9af7",
        body: `${event.seat}号 ${desc}`,
        isPrivate: true,
      };
    }

    case "dawn_announced":
      return {
        seq: event.seq,
        day: event.day,
        tag: `第${event.day}天`,
        tagColor: "#e0af68",
        body: event.peaceful
          ? "天亮了，昨晚是平安夜。"
          : `天亮了，昨晚出局：${event.deaths.map((s) => `${s}号`).join("、")}`,
        bodyColor: "#e0af68",
      };

    case "player_died":
      return {
        seq: event.seq,
        day: event.day,
        tag: "出局",
        tagColor: "#f7768e",
        body: `${event.seat}号 死亡（${DEATH_CAUSE_LABELS[event.cause]}）`,
      };

    case "hunter_shot":
      return {
        seq: event.seq,
        day: event.day,
        tag: "猎人",
        tagColor: "#e0af68",
        body:
          event.target !== null
            ? `${event.seat}号 亮牌猎人，开枪带走 ${event.target}号！`
            : `${event.seat}号 亮牌猎人，选择压枪不开枪。`,
      };

    case "last_words":
      return {
        seq: event.seq,
        day: event.day,
        tag: "遗言",
        tagColor: "#c0caf5",
        body: `[${event.seat}号] ${event.message}`,
      };

    case "day_speech":
      return {
        seq: event.seq,
        day: event.day,
        tag: event.isPK ? "PK发言" : "发言",
        tagColor: event.isPK ? "#ff9e64" : "#9ece6a",
        body: `[${event.seat}号] ${event.message}`,
      };

    case "vote_cast":
      return {
        seq: event.seq,
        day: event.day,
        tag: event.isPK ? "PK投票" : "投票",
        tagColor: "#7dcfff",
        body: `${event.seat}号 → ${
          event.target !== null ? `${event.target}号` : "弃票"
        }`,
      };

    case "vote_result": {
      const tallyStr = Object.entries(event.tally)
        .map(([seat, count]) => `${seat}号:${count}票`)
        .join(" / ");
      let outcomeStr = "平安日，无人出局";
      if (event.outcome === "exile" && event.exiledSeat !== undefined) {
        outcomeStr = `${event.exiledSeat}号 被放逐出局`;
      } else if (event.outcome === "pk" && event.pkCandidates) {
        outcomeStr = `平票进入 PK：${event.pkCandidates.map((s) => `${s}号`).join("、")}`;
      }
      return {
        seq: event.seq,
        day: event.day,
        tag: "计票",
        tagColor: "#e0af68",
        body: `${outcomeStr}${tallyStr ? `（${tallyStr}）` : ""}`,
        bodyColor: "#e0af68",
      };
    }

    case "player_thought":
      // Rendered in the Inspector panel, not cluttering the public event feed
      return null;

    case "audit_log":
      return {
        seq: event.seq,
        day: event.day,
        tag: event.level === "error" ? "错误" : "审计",
        tagColor: event.level === "error" ? "#ff5555" : "#565f89",
        body: `${event.seat ? `[${event.seat}号] ` : ""}${event.code}: ${event.message}`,
        bodyColor: "#565f89",
        isPrivate: true,
      };

    case "game_over":
      return {
        seq: event.seq,
        day: event.day,
        tag: "终局",
        tagColor: event.winner === "villagers" ? "#9ece6a" : "#f7768e",
        body: `${CAMP_LABELS[event.winner]}胜利！${event.reason}`,
        bodyColor: event.winner === "villagers" ? "#9ece6a" : "#f7768e",
      };
  }
}

export function extractSeatThoughts(
  events: GameEvent[],
  seat: SeatId,
): Array<{ seq: number; day: number; tool: ToolName; thought: string }> {
  const result: Array<{ seq: number; day: number; tool: ToolName; thought: string }> = [];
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
