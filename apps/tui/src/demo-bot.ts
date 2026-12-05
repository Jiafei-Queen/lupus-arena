import type { Action, PlayerDecision, PlayerView, SeatId } from "@lupus/protocol";
import { ScriptedPlayerController, type ControllerContext } from "@lupus/runtime";

function pickDeterministic<T>(items: T[], seed: number): T {
  const idx = Math.abs(seed) % items.length;
  return items[idx]!;
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function streamThought(
  thought: string,
  ctx: ControllerContext,
  stepDelayMs: number,
): Promise<void> {
  if (!ctx.onThoughtDelta) {
    await sleep(stepDelayMs, ctx.abortSignal);
    return;
  }
  const chunkSize = 6;
  const perChunk = Math.max(12, Math.floor(stepDelayMs / Math.ceil(thought.length / chunkSize)));
  for (let i = 0; i < thought.length; i += chunkSize) {
    if (ctx.abortSignal?.aborted) throw new Error("Aborted");
    ctx.onThoughtDelta(thought.slice(i, i + chunkSize));
    await sleep(perChunk, ctx.abortSignal);
  }
}

function getKnownSeerChecks(view: PlayerView): Array<{ target: SeatId; alignment: "werewolf" | "good" }> {
  const checks: Array<{ target: SeatId; alignment: "werewolf" | "good" }> = [];
  for (const ev of view.events) {
    if (ev.type === "seer_checked" && ev.seat === view.self.seat) {
      checks.push({ target: ev.target, alignment: ev.alignment });
    }
  }
  return checks;
}

function decideDemoAction(view: PlayerView, ctx: ControllerContext): PlayerDecision {
  const pending = view.pendingAction;
  if (!pending) {
    return { thought: "暂无待执行动作。", action: ctx.fallback() };
  }

  const self = view.self;
  const seed = view.day * 31 + self.seat * 17 + view.events.length * 7;
  const aliveOthers = view.seats
    .filter((s) => s.alive && s.seat !== self.seat)
    .map((s) => s.seat);
  const teammates = new Set(self.wolfTeammates ?? []);
  const nonWolfAlive = aliveOthers.filter((s) => !teammates.has(s));
  const seerChecks = getKnownSeerChecks(view);

  switch (pending.tool) {
    case "wolf_chat": {
      const target =
        nonWolfAlive.length > 0 ? pickDeterministic(nonWolfAlive, seed) : aliveOthers[0] ?? 1;
      const thought = `我是狼人，优先和队友沟通今晚集火 ${target}号，明天白天注意倒钩或悍跳节奏。`;
      const action: Action = {
        tool: "wolf_chat",
        messages: [`今晚先刀 ${target}号吧`, "明天看白天发言再决定冲不冲票"],
      };
      return { thought, action };
    }

    case "wolf_kill": {
      const legal = pending.legalTargets ?? nonWolfAlive;
      const preferred = legal.filter((s) => !teammates.has(s));
      const pool = preferred.length > 0 ? preferred : legal;
      const target = pickDeterministic(pool, seed);
      return {
        thought: `综合场上局势，今晚选择击杀 ${target}号，压缩好人轮次。`,
        action: { tool: "wolf_kill", target },
      };
    }

    case "seer_check": {
      const legal = pending.legalTargets ?? aliveOthers;
      const checkedSet = new Set(seerChecks.map((c) => c.target));
      const unchecked = legal.filter((s) => !checkedSet.has(s));
      const pool = unchecked.length > 0 ? unchecked : legal;
      const target = pickDeterministic(pool, seed);
      return {
        thought: `第${view.day}夜尚未掌握 ${target}号 的底牌，今晚查验 ${target}号 获取信息。`,
        action: { tool: "seer_check", target },
      };
    }

    case "witch_act": {
      const opts = pending.witchOptions;
      if (opts?.canSave && opts.saveTarget !== null) {
        return {
          thought: `今晚 ${opts.saveTarget}号 倒牌，解药还在手里，选择救起保住轮次。`,
          action: { tool: "witch_act", decision: "save" },
        };
      }
      if (opts?.canPoison && opts.poisonTargets.length > 0 && view.day >= 2) {
        const target = pickDeterministic(opts.poisonTargets, seed);
        return {
          thought: `局势进入第${view.day}夜，怀疑 ${target}号 狼面较大，直接撒毒带走。`,
          action: { tool: "witch_act", decision: "poison", target },
        };
      }
      return {
        thought: "今晚暂不使用药水，保留技能观察白天发言。",
        action: { tool: "witch_act", decision: "pass" },
      };
    }

    case "hunter_shoot": {
      const legal = pending.legalTargets ?? aliveOthers;
      if (legal.length === 0) {
        return {
          thought: "场上没有可开枪目标，选择压枪。",
          action: { tool: "hunter_shoot", target: null },
        };
      }
      const target = pickDeterministic(legal, seed);
      return {
        thought: `我是猎人出局，根据之前发言怀疑 ${target}号，开枪带走 ${target}号！`,
        action: { tool: "hunter_shoot", target },
      };
    }

    case "last_words": {
      let messages = [
        `我${self.seat}号是好人，今天这票投错啦`,
        "大家多复盘票型，别被狼人带节奏",
      ];
      if (self.role === "seer" && seerChecks.length > 0) {
        const report = seerChecks
          .map((c) => `${c.target}号${c.alignment === "werewolf" ? "查杀" : "金水"}`)
          .join("、");
        messages = [
          `我底牌预言家，验人：${report}`,
          "好人按我的验人推，别投错！",
        ];
      }
      return {
        thought: "发表遗言，留下关键视角信息帮助己方阵营。",
        action: { tool: "last_words", messages },
      };
    }

    case "day_speak": {
      const suspectPool = self.camp === "werewolves" ? nonWolfAlive : aliveOthers;
      const suspect =
        suspectPool.length > 0 ? pickDeterministic(suspectPool, seed + 3) : self.seat;

      if (self.role === "seer" && seerChecks.length > 0) {
        const latest = seerChecks[seerChecks.length - 1]!;
        const label = latest.alignment === "werewolf" ? "查杀" : "金水";
        return {
          thought: `我是真预言家，起跳报出昨晚验人：${latest.target}号 ${label}，争取好人信任。`,
          action: {
            tool: "day_speak",
            messages: [
              `我跳预言家，昨晚验的 ${latest.target}号，${label}`,
              "大家注意听后置位发言，今天围绕验人出人，过",
            ],
          },
        };
      }

      if (self.camp === "werewolves") {
        return {
          thought: `我是狼人，伪装成闭眼好人把焦点引向 ${suspect}号，避免暴露队友。`,
          action: {
            tool: "day_speak",
            messages: [
              "我平民，先表个水",
              `听下来 ${suspect}号 有点怪，今天倾向出 ${suspect}号`,
            ],
          },
        };
      }

      return {
        thought: `我是好人牌，分析场上发言后觉得 ${suspect}号 逻辑存在漏洞，表水并点出怀疑对象。`,
        action: {
          tool: "day_speak",
          messages: [
            "我好人牌，目前对 " + `${suspect}号` + " 比较怀疑",
            `先听听 ${suspect}号 后面怎么聊吧，过`,
          ],
        },
      };
    }

    case "cast_vote": {
      const legal = pending.legalTargets ?? aliveOthers;
      // If seer found a wolf that is legal, vote them!
      const knownWolf = seerChecks.find(
        (c) => c.alignment === "werewolf" && legal.includes(c.target),
      );
      if (knownWolf) {
        return {
          thought: `已查验 ${knownWolf.target}号 为狼人，坚定投票放逐。`,
          action: { tool: "cast_vote", target: knownWolf.target },
        };
      }
      const preferred =
        self.camp === "werewolves"
          ? legal.filter((s) => !teammates.has(s))
          : legal;
      const pool = preferred.length > 0 ? preferred : legal;
      if (pool.length === 0) {
        return {
          thought: "没有合适目标，选择弃票。",
          action: { tool: "cast_vote", target: null },
        };
      }
      const target = pickDeterministic(pool, seed + 5);
      return {
        thought: `综合本轮发言，决定投票放逐 ${target}号。`,
        action: { tool: "cast_vote", target },
      };
    }
  }
}

export function createDemoBotController(
  seat: SeatId,
  label = `DemoBot-${seat}`,
  stepDelayMs = 450,
): ScriptedPlayerController {
  return new ScriptedPlayerController({
    seat,
    label,
    handler: async (view, ctx) => {
      const decision = decideDemoAction(view, ctx);
      if (decision.thought) {
        await streamThought(decision.thought, ctx, stepDelayMs);
      } else {
        await sleep(stepDelayMs, ctx.abortSignal);
      }
      return decision;
    },
  });
}
