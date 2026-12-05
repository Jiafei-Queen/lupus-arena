import {
  ActionSchema,
  extractSpeechMessages,
  isGodRole,
  type Action,
  type Camp,
  type PendingAction,
  type PendingStep,
  type SeatId,
  type WitchOptions,
} from "@lupus/protocol";

export const MAX_TURN_MESSAGES = 8;
import {
  getAliveRole,
  getAliveSeats,
  getAliveWolves,
  getSeat,
  type GodState,
} from "./state.ts";

export interface WinCheckResult {
  winner: Camp;
  reason: string;
}

export function checkWinCondition(state: GodState): WinCheckResult | null {
  let aliveWolves = 0;
  let aliveGods = 0;
  let aliveVillagers = 0;

  for (const s of state.seats) {
    if (!s.alive) continue;
    if (s.role === "werewolf") {
      aliveWolves++;
    } else if (isGodRole(s.role)) {
      aliveGods++;
    } else {
      aliveVillagers++;
    }
  }

  if (aliveWolves === 0) {
    return {
      winner: "villagers",
      reason: "所有狼人已出局，好人阵营获胜。",
    };
  }
  if (aliveGods === 0) {
    return {
      winner: "werewolves",
      reason: "所有神职已出局（屠神），狼人阵营获胜。",
    };
  }
  if (aliveVillagers === 0) {
    return {
      winner: "werewolves",
      reason: "所有平民已出局（屠民），狼人阵营获胜。",
    };
  }
  if (
    state.preset.winCondition === "side_or_parity" &&
    aliveWolves >= aliveGods + aliveVillagers
  ) {
    return {
      winner: "werewolves",
      reason: "存活狼人数量不少于好人数量（绑票），狼人阵营获胜。",
    };
  }
  return null;
}

export function getWitchOptions(state: GodState, witchSeat: SeatId): WitchOptions {
  const wolfTarget = state.night.wolfTarget;
  const isSelfTargeted = wolfTarget === witchSeat;
  const canSaveSelf =
    !isSelfTargeted || (state.day === 1 && state.preset.witchCanSelfSaveNight1);

  const canSave =
    state.witch.antidoteAvailable && wolfTarget !== null && canSaveSelf;

  const canPoison = state.witch.poisonAvailable;
  const poisonTargets = canPoison
    ? getAliveSeats(state)
        .filter((s) => s.seat !== witchSeat)
        .map((s) => s.seat)
    : [];

  return {
    canSave,
    saveTarget: state.witch.antidoteAvailable ? wolfTarget : null,
    canPoison,
    poisonTargets,
  };
}

export function getDayVoters(state: GodState): SeatId[] {
  const alive = getAliveSeats(state).map((s) => s.seat);
  if (!state.dayState.isPK) {
    return alive;
  }
  const pkSet = new Set(state.dayState.pkCandidates);
  const nonPk = alive.filter((seat) => !pkSet.has(seat));
  return nonPk.length > 0 ? nonPk : alive;
}

export function getPendingStep(state: GodState): PendingStep | null {
  if (state.phase === "GameOver" || state.phase === "Setup") {
    return null;
  }

  const aliveIds = getAliveSeats(state).map((s) => s.seat);

  switch (state.phase) {
    case "Night_WolfChat": {
      const nextSeat = state.night.wolfChatQueue[0];
      if (nextSeat === undefined) return null;
      const remainingAfter = state.night.wolfChatQueue.slice(1);
      const roundInfo =
        state.preset.maxWolfChatRounds === 1
          ? "本夜仅 1 轮，每人只有这一次发言机会，全员说完直接落刀"
          : `第 ${state.night.wolfChatRound}/${state.preset.maxWolfChatRounds} 轮`;
      const orderInfo =
        remainingAfter.length > 0
          ? `你之后还有 ${remainingAfter.map((s) => `${s}号`).join("、")} 发言`
          : "你是本轮最后一位发言的狼人，说完即进入落刀";
      return {
        mode: "sequential",
        phase: state.phase,
        day: state.day,
        actions: [
          {
            seat: nextSeat,
            tool: "wolf_chat",
            turnMessageCount: state.turnMessageCount,
            maxTurnMessages: MAX_TURN_MESSAGES,
            promptHint: `第 ${state.day} 夜狼人密聊（${roundInfo}；${orderInfo}）：与队友商讨今晚刀口与白天战术，请把想法一次说完。`,
          },
        ],
      };
    }

    case "Night_WolfKill": {
      const pendingWolves = getAliveWolves(state)
        .map((s) => s.seat)
        .filter((seat) => state.night.wolfKillVotes[String(seat)] === undefined);
      if (pendingWolves.length === 0) return null;
      return {
        mode: "concurrent",
        phase: state.phase,
        day: state.day,
        actions: pendingWolves.map((seat) => ({
          seat,
          tool: "wolf_kill",
          legalTargets: aliveIds,
          promptHint: `第 ${state.day} 夜落刀：请选择今晚要击杀的存活玩家座位号。`,
        })),
      };
    }

    case "Night_Seer": {
      const seer = getAliveRole(state, "seer");
      if (!seer) return null;
      const legalTargets = aliveIds.filter((id) => id !== seer.seat);
      return {
        mode: "sequential",
        phase: state.phase,
        day: state.day,
        actions: [
          {
            seat: seer.seat,
            tool: "seer_check",
            legalTargets,
            promptHint: `第 ${state.day} 夜预言家查验：请选择一名其他存活玩家查验其阵营。`,
          },
        ],
      };
    }

    case "Night_Witch": {
      const witch = getAliveRole(state, "witch");
      if (!witch) return null;
      const witchOptions = getWitchOptions(state, witch.seat);
      const saveInfo =
        witchOptions.saveTarget !== null
          ? `今晚 ${witchOptions.saveTarget} 号玩家被刀${witchOptions.canSave ? "（可使用解药救人）" : "（无法使用解药）"}`
          : "你已没有解药，无法获知今晚刀口";
      const poisonInfo = witchOptions.canPoison
        ? "你仍有毒药，可选择毒杀一名其他存活玩家"
        : "你已没有毒药";
      return {
        mode: "sequential",
        phase: state.phase,
        day: state.day,
        actions: [
          {
            seat: witch.seat,
            tool: "witch_act",
            legalTargets: witchOptions.poisonTargets,
            witchOptions,
            promptHint: `第 ${state.day} 夜女巫行动：${saveInfo}；${poisonInfo}。同夜不可同时使用双药。`,
          },
        ],
      };
    }

    case "Dawn_Hunter":
    case "Day_Hunter": {
      if (!state.hunterPending) return null;
      const legalTargets = aliveIds.filter(
        (id) => id !== state.hunterPending!.seat,
      );
      return {
        mode: "sequential",
        phase: state.phase,
        day: state.day,
        actions: [
          {
            seat: state.hunterPending.seat,
            tool: "hunter_shoot",
            legalTargets,
            allowNullTarget: true,
            promptHint: "你已出局，作为猎人你可以开枪带走一名存活玩家，或选择 null 放弃开枪。",
          },
        ],
      };
    }

    case "Dawn_LastWords":
    case "Day_LastWords": {
      const entry = state.lastWordsQueue[0];
      if (!entry) return null;
      return {
        mode: "sequential",
        phase: state.phase,
        day: state.day,
        actions: [
          {
            seat: entry.seat,
            tool: "last_words",
            turnMessageCount: state.turnMessageCount,
            maxTurnMessages: MAX_TURN_MESSAGES,
            promptHint:
              entry.context === "night1"
                ? "你在首夜出局，请发表你的遗言。"
                : "你在白天被放逐出局，请发表你的遗言。",
          },
        ],
      };
    }

    case "Day_Discuss":
    case "Day_PK_Discuss": {
      const nextSeat = state.dayState.speakQueue[0];
      if (nextSeat === undefined) return null;
      const isPK = state.phase === "Day_PK_Discuss";
      const remainingAfter = state.dayState.speakQueue.slice(1);
      const orderInfo =
        remainingAfter.length > 0
          ? `你之后还有 ${remainingAfter.map((s) => `${s}号`).join("、")} 依次发言`
          : "你是本轮最后一位发言者，说完即直接进入投票";
      return {
        mode: "sequential",
        phase: state.phase,
        day: state.day,
        actions: [
          {
            seat: nextSeat,
            tool: "day_speak",
            turnMessageCount: state.turnMessageCount,
            maxTurnMessages: MAX_TURN_MESSAGES,
            promptHint: isPK
              ? `第 ${state.day} 天 PK 发言（PK 仅此一轮发言，说完直接再次投票；${orderInfo}）：你是平票候选人之一，请抓紧这次机会拉票或自证。`
              : `第 ${state.day} 天公开发言（今天每人只有这一次发言机会，全员说完直接进入放逐投票；${orderInfo}）：请把关键信息、判断和投票意向一次说完。`,
          },
        ],
      };
    }

    case "Day_Vote":
    case "Day_PK_Vote": {
      const isPK = state.phase === "Day_PK_Vote";
      const allVoters = getDayVoters(state);
      const voters = allVoters.filter(
        (seat) => state.dayState.votes[String(seat)] === undefined,
      );
      if (voters.length === 0) return null;
      const legalTargets = isPK ? [...state.dayState.pkCandidates] : aliveIds;
      const requiredVotes = Math.ceil(allVoters.length / 2);
      const thresholdNote = state.preset.dayVoteRequireHalf
        ? `（当前 ${allVoters.length} 人投票，需达到 ≥${requiredVotes} 票方可放逐，否则平安日）`
        : "";
      const promptHint = isPK
        ? `第 ${state.day} 天 PK 投票：请从平票候选人 [${legalTargets.join(", ")}] 中投票放逐一人，或传 null 弃票${thresholdNote}。`
        : `第 ${state.day} 天放逐投票：请从存活玩家中选择一人投票放逐，或传 null 弃票${thresholdNote}。`;
      return {
        mode: "concurrent",
        phase: state.phase,
        day: state.day,
        actions: voters.map((seat) => ({
          seat,
          tool: "cast_vote",
          legalTargets,
          allowNullTarget: true,
          promptHint,
        })),
      };
    }
  }
}

export type ValidationResult = { ok: true } | { ok: false; error: string };

export function validateAction(
  state: GodState,
  seat: SeatId,
  rawAction: Action,
): ValidationResult {
  const parsed = ActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return {
      ok: false,
      error: `动作参数格式非法: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
    };
  }
  const action = parsed.data;

  const pending = getPendingStep(state);
  if (!pending) {
    return { ok: false, error: `当前阶段 (${state.phase}) 不接受任何玩家动作。` };
  }

  const expected = pending.actions.find((a) => a.seat === seat);
  if (!expected) {
    return {
      ok: false,
      error: `当前未轮到 ${seat} 号玩家行动（阶段: ${state.phase}）。`,
    };
  }

  if (action.tool !== expected.tool) {
    return {
      ok: false,
      error: `当前阶段必须调用工具 "${expected.tool}"，但收到 "${action.tool}"。`,
    };
  }

  switch (action.tool) {
    case "wolf_chat":
    case "day_speak":
    case "last_words": {
      const msgs = extractSpeechMessages(action);
      const isDone = action.done ?? true;
      if (msgs.length === 0) {
        if (!isDone) {
          return { ok: false, error: "发言内容不能为空。" };
        }
        if (state.turnMessageCount <= 0) {
          return {
            ok: false,
            error: "本轮尚未发言，请先输入发言内容或发送过麦消息。",
          };
        }
        return { ok: true };
      }
      if (state.turnMessageCount + msgs.length > MAX_TURN_MESSAGES) {
        return {
          ok: false,
          error: `单轮发言最多 ${MAX_TURN_MESSAGES} 条消息（当前已发 ${state.turnMessageCount} 条）。`,
        };
      }
      return { ok: true };
    }

    case "wolf_kill":
    case "seer_check": {
      const legal = expected.legalTargets ?? [];
      if (!legal.includes(action.target)) {
        return {
          ok: false,
          error: `目标 ${action.target} 号不合法。可选目标: [${legal.join(", ")}]。`,
        };
      }
      return { ok: true };
    }

    case "hunter_shoot":
    case "cast_vote": {
      if (action.target === null) {
        return { ok: true };
      }
      const legal = expected.legalTargets ?? [];
      if (!legal.includes(action.target)) {
        return {
          ok: false,
          error: `目标 ${action.target} 号不合法。可选目标: [${legal.join(", ")}] 或 null。`,
        };
      }
      return { ok: true };
    }

    case "witch_act": {
      const opts = expected.witchOptions;
      if (!opts) {
        return { ok: false, error: "女巫行动选项缺失。" };
      }
      if (action.decision === "pass") {
        return { ok: true };
      }
      if (action.decision === "save") {
        if (!opts.canSave || opts.saveTarget === null) {
          return {
            ok: false,
            error: "当前无法使用解药（解药已用完、无人被刀或不允许自救）。",
          };
        }
        if (action.target !== undefined && action.target !== opts.saveTarget) {
          return {
            ok: false,
            error: `解药只能救今晚被刀的 ${opts.saveTarget} 号玩家，不能指定 ${action.target} 号。`,
          };
        }
        return { ok: true };
      }
      if (action.decision === "poison") {
        if (!opts.canPoison) {
          return { ok: false, error: "毒药已用完，无法使用毒药。" };
        }
        if (action.target === undefined) {
          return { ok: false, error: "使用毒药时必须指定 target 座位号。" };
        }
        if (!opts.poisonTargets.includes(action.target)) {
          return {
            ok: false,
            error: `毒药目标 ${action.target} 号不合法。可选目标: [${opts.poisonTargets.join(", ")}]。`,
          };
        }
        return { ok: true };
      }
      return { ok: false, error: "未知的女巫行动决策。" };
    }
  }
}

export function getFallbackAction(state: GodState, seat: SeatId): Action {
  const pending = getPendingStep(state);
  const expected: PendingAction | undefined = pending?.actions.find(
    (a) => a.seat === seat,
  );
  if (!expected) {
    throw new Error(`No pending action for seat ${seat} in phase ${state.phase}`);
  }

  switch (expected.tool) {
    case "wolf_chat":
      return state.turnMessageCount > 0
        ? { tool: "wolf_chat", done: true }
        : { tool: "wolf_chat", message: "（沉默）", done: true };
    case "wolf_kill": {
      const targets = expected.legalTargets ?? [];
      const nonWolf = targets.find((t) => getSeat(state, t)?.role !== "werewolf");
      const target = nonWolf ?? targets[0];
      if (target === undefined) {
        throw new Error("No legal wolf_kill target available");
      }
      return { tool: "wolf_kill", target };
    }
    case "seer_check": {
      const target = expected.legalTargets?.[0];
      if (target === undefined) {
        throw new Error("No legal seer_check target available");
      }
      return { tool: "seer_check", target };
    }
    case "witch_act":
      return { tool: "witch_act", decision: "pass" };
    case "hunter_shoot":
      return { tool: "hunter_shoot", target: null };
    case "day_speak":
      return state.turnMessageCount > 0
        ? { tool: "day_speak", done: true }
        : { tool: "day_speak", message: "过。", done: true };
    case "cast_vote":
      return { tool: "cast_vote", target: null };
    case "last_words":
      return state.turnMessageCount > 0
        ? { tool: "last_words", done: true }
        : { tool: "last_words", message: "暂无遗言。", done: true };
  }
}
