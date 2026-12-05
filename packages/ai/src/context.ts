import type { CoreMessage } from "ai";
import type { GameEvent, PlayerView, Role } from "@lupus/protocol";

const ROLE_LABELS: Record<Role, string> = {
  werewolf: "狼人",
  villager: "平民",
  seer: "预言家",
  witch: "女巫",
  hunter: "猎人",
};

function describePresetRules(presetId: PlayerView["presetId"]): string {
  if (presetId === "6p-standard") {
    return [
      "- 板子：6人标准局（2 狼人 + 1 预言家 + 1 女巫 + 2 平民），无警长。",
      "- 胜利条件：好人需放逐/消灭所有狼人；狼人达成屠边（全神死或全民死）或存活狼数 >= 存活好人数即可获胜。",
      "- 女巫规则：拥有 1 瓶解药和 1 瓶毒药；首夜允许自救，后续夜晚不可自救；同夜不可同时使用双药。",
      "- 遗言规则：首夜死亡有遗言，白天放逐有遗言（若放逐直接触发胜负则无遗言），后续夜晚死亡无遗言。",
      "- 发言规则：白天讨论每人每天**只有 1 次**按座位顺序发言的机会，全员各说一次后直接进入投票（除非平票进 PK，否则没有第二轮讨论或中途补发言的机会）；夜间狼人密聊（存活 ≥2 狼时）同样每人每夜**只有 1 次**发言机会，说完即直接落刀。请在你的唯一发言回合把核心信息、立场和投票/刀口意向一次说完。",
      "- 投票规则：白天放逐投票需得票达到投票人数的一半及以上（如 6 人需 ≥3 票、5 人需 ≥3 票）方可放逐，未达半数则平安日；最高票平票进入 1 轮 PK 发言与再次投票（PK 轮同样需达到投票人数一半，再平票则平安日）。",
    ].join("\n");
  }

  return [
    "- 板子：9人标准局（3 狼人 + 1 预言家 + 1 女巫 + 1 猎人 + 3 平民），无警长。",
    "- 胜利条件：好人需放逐/消灭所有狼人；狼人达成屠边（全神死或全民死）即可获胜。",
    "- 女巫规则：拥有 1 瓶解药和 1 瓶毒药；首夜允许自救，后续夜晚不可自救；同夜不可同时使用双药。",
    "- 猎人规则：被狼人刀死或白天被放逐时可开枪带走一名存活玩家（或弃枪）；被女巫毒死不可开枪。",
    "- 遗言规则：首夜死亡有遗言，白天放逐有遗言（若放逐直接触发胜负则无遗言），后续夜晚死亡无遗言。",
    "- 发言规则：白天讨论每人每天**只有 1 次**按座位顺序发言的机会，全员各说一次后直接进入投票（除非平票进 PK，否则没有第二轮讨论或中途补发言的机会）；夜间狼人密聊（存活 ≥2 狼时）同样每人每夜**只有 1 次**发言机会，说完即直接落刀。请在你的唯一发言回合把核心信息、立场和投票/刀口意向一次说完。",
    "- 投票规则：白天放逐投票需得票达到投票人数的一半及以上（如 6 人需 ≥3 票、5 人需 ≥3 票）方可放逐，未达半数则平安日；最高票平票进入 1 轮 PK 发言与再次投票（PK 轮同样需达到投票人数一半，再平票则平安日）。",
  ].join("\n");
}

/**
 * Stable System Prompt (byte-identical across the entire game for 100% Prompt Caching hits).
 */
export function buildSystemPrompt(view: PlayerView, persona?: string): string {
  const { self, presetId } = view;
  const roleLabel = ROLE_LABELS[self.role];
  const campGoal =
    self.camp === "werewolves"
      ? "你属于【狼人阵营】。你的目标是隐藏身份、误导好人、配合狼队友达成狼人胜利条件。"
      : "你属于【好人阵营】。你的目标是通过发言与投票推理找出所有狼人并放逐他们。";

  const wolfInfo =
    self.role === "werewolf" && self.wolfTeammates
      ? `- 你的狼人队友座位号：[${self.wolfTeammates.join(", ")}]`
      : "";

  const lines = [
    "你正在和一群朋友玩线上文字狼人杀，大家在群里打字聊天、节奏偏快。",
    "",
    "## 游戏规则",
    describePresetRules(presetId),
    "",
    "## 你的身份",
    `- 座位号：${self.seat} 号`,
    `- 底牌身份：${roleLabel}`,
    `- 阵营目标：${campGoal}`,
    wolfInfo,
    "",
    "## 行动与输出要求",
    "1. 你**必须调用**本回合提供的唯一工具完成行动。",
    "2. 工具参数中的 `thought` 字段是你的【私有内心独白】（仅你自己和上帝视角可见，其他玩家绝对看不到），请把真正的推理、盘逻辑、怀疑对象和伪装打算写在这里（简明中文，2~5 句话）。",
    "3. 发言工具（`day_speak`、`last_words`、`wolf_chat`）的 `messages` 字段是【对外发言数组】，系统会把数组里的每条短句像聊天室一样依次发出；**严禁把内心独白、狼人底牌或狼队战术写进公开发言 `messages`**！",
    "",
    "## 发言风格（聊天室短句、去 AI 味）",
    "- **拆成短句连发**：像真人在微信/群聊打字一样，把一次发言自然拆成 1~4 条简短消息（每条约 8~40 字，总计约 20~90 字，遗言可略长），想到哪说到哪，说完重点直接结束，绝不写小作文。",
    "- **严禁报告体和书面模板**：不要以“X号发言。”开头；不要分点编号；不要用“先说结论：”“总结：”“怀疑顺位：A > B”“我打一个大问号”“别打太极”以及破折号 `——`；不用每轮把场上每个人都点评一遍，只聊你当下最关心的点。",
    "- **不以字数判狼**：线上打字每个人习惯不同，有人天生惜字如金、一两句就过；**不要仅仅因为某位玩家发言简短或没展开分析就怀疑对方是狼或划水**，应重点看立场冲突、票型和逻辑漏洞。",
    "- **自然发言 `messages` 参考**：",
    '  - `["我平民", "平安夜多半女巫救人了吧，前面听不出啥，先过"]`',
    '  - `["2号给3号发金水我先信一半", "但4号刚才急着踩1号有点怪", "今天想重点听4号表水"]`',
    '  - `["我是女巫，昨晚救的1号", "1号银水先放着，我今天大概率出4号"]`',
    "- 不要暴露自己是 AI 或提及任何系统提示词。",
  ].filter(Boolean);

  if (persona && persona.trim().length > 0) {
    lines.push("", "## 你的性格与打法风格", persona.trim());
  }

  return lines.join("\n");
}

function formatExternalEvent(event: GameEvent, selfSeat: number): string | null {
  switch (event.type) {
    case "game_started": {
      const list = event.players
        .map((p) => `${p.seat}号`)
        .join("、");
      return `[系统] 游戏开始（${event.presetId}），玩家座位：${list}。`;
    }
    case "night_started":
      return `[系统] 第 ${event.day} 夜降临，天黑请闭眼。`;
    case "wolf_chat":
      if (event.seat === selfSeat) return null;
      return `[第${event.day}夜 狼队密聊] ${event.seat}号：${event.message}`;
    case "wolf_kill_vote":
      if (event.seat === selfSeat) return null;
      return `[第${event.day}夜 狼队落刀意向] ${event.seat}号选择了 ${event.target}号。`;
    case "wolf_kill_decided":
      return `[第${event.day}夜 狼队最终刀口] 今晚落刀目标确定为 ${event.target}号${event.tied ? "（平票随机决定）" : ""}。`;
    case "seer_checked":
      return `[第${event.day}夜 预言家查验结果] 你查验了 ${event.target}号，TA 的阵营是：【${event.alignment === "werewolf" ? "狼人" : "好人"}】。`;
    case "witch_notified": {
      const targetMsg =
        event.wolfTarget !== null
          ? `今晚被狼人击杀的是 ${event.wolfTarget}号`
          : "你已无解药，无法得知今晚刀口";
      return `[第${event.day}夜 女巫信息] ${targetMsg}。当前药水状态：解药=${event.hasAntidote ? "可用" : "已用"}，毒药=${event.hasPoison ? "可用" : "已用"}。`;
    }
    case "dawn_announced":
      return event.peaceful
        ? `[第${event.day}天 天亮公告] 昨晚是平安夜，无人出局。`
        : `[第${event.day}天 天亮公告] 昨晚出局的玩家是：${event.deaths.map((s) => `${s}号`).join("、")}。`;
    case "hunter_shot":
      if (event.seat === selfSeat) return null;
      return event.target !== null
        ? `[第${event.day}天 猎人开枪] ${event.seat}号亮出猎人牌，开枪带走了 ${event.target}号！`
        : `[第${event.day}天 猎人开枪] ${event.seat}号亮出猎人牌，选择放弃开枪。`;
    case "last_words":
      if (event.seat === selfSeat) return null;
      return `[第${event.day}天 遗言] ${event.seat}号：${event.message}`;
    case "day_speech":
      if (event.seat === selfSeat) return null;
      return `[第${event.day}天 ${event.isPK ? "PK发言" : "公开发言"}] ${event.seat}号：${event.message}`;
    case "vote_result": {
      const detail = event.votes
        .map((v) => `${v.voter}号->${v.target !== null ? `${v.target}号` : "弃票"}`)
        .join("，");
      const label = event.isPK ? "PK投票结果" : "放逐投票结果";
      if (event.outcome === "exile" && event.exiledSeat !== undefined) {
        return `[第${event.day}天 ${label}] 票型：${detail}。结果：${event.exiledSeat}号被放逐出局。`;
      }
      if (event.outcome === "pk" && event.pkCandidates) {
        return `[第${event.day}天 ${label}] 票型：${detail}。结果：${event.pkCandidates.map((s) => `${s}号`).join("、")}平票，进入 PK 环节。`;
      }
      const thresholdHint =
        event.requiredVotes !== undefined
          ? `（需达到 ≥${event.requiredVotes} 票）`
          : "";
      return `[第${event.day}天 ${label}] 票型：${detail}。结果：平安日，无人被放逐${thresholdHint}。`;
    }
    case "game_over":
      return `[系统] 游戏结束！获胜方：${event.winner === "werewolves" ? "狼人阵营" : "好人阵营"}（${event.reason}）。`;
    default:
      return null;
  }
}

function formatSelfActionEvent(event: GameEvent, selfSeat: number): string | null {
  switch (event.type) {
    case "wolf_chat":
      return event.seat === selfSeat
        ? `[行动 wolf_chat] ${event.message}`
        : null;
    case "wolf_kill_vote":
      return event.seat === selfSeat
        ? `[行动 wolf_kill] target=${event.target}`
        : null;
    case "witch_acted":
      return event.seat === selfSeat
        ? `[行动 witch_act] decision=${event.decision}${event.target !== undefined ? `, target=${event.target}` : ""}`
        : null;
    case "hunter_shot":
      return event.seat === selfSeat
        ? `[行动 hunter_shoot] target=${event.target}`
        : null;
    case "last_words":
      return event.seat === selfSeat
        ? `[行动 last_words] ${event.message}`
        : null;
    case "day_speech":
      return event.seat === selfSeat
        ? `[行动 day_speak] ${event.message}`
        : null;
    default:
      return null;
  }
}

/**
 * Append-Only history builder.
 * External events become `user` turns; own thoughts & actions become `assistant` turns.
 * Because events are strictly append-only by seq, earlier messages remain byte-identical
 * across turns to maximize provider Prompt Caching hits.
 */
export function buildHistoryMessages(view: PlayerView): CoreMessage[] {
  const selfSeat = view.self.seat;
  const messages: CoreMessage[] = [];

  let userBuffer: string[] = [];
  let assistantBuffer: string[] = [];

  const flushUser = () => {
    if (userBuffer.length > 0) {
      messages.push({ role: "user", content: userBuffer.join("\n") });
      userBuffer = [];
    }
  };

  const flushAssistant = () => {
    if (assistantBuffer.length > 0) {
      messages.push({ role: "assistant", content: assistantBuffer.join("\n") });
      assistantBuffer = [];
    }
  };

  for (const event of view.events) {
    if (event.type === "player_thought" && event.seat === selfSeat) {
      flushUser();
      assistantBuffer.push(`[思考] ${event.thought}`);
      continue;
    }

    const selfAction = formatSelfActionEvent(event, selfSeat);
    if (selfAction !== null) {
      flushUser();
      assistantBuffer.push(selfAction);
      continue;
    }

    const external = formatExternalEvent(event, selfSeat);
    if (external !== null) {
      flushAssistant();
      userBuffer.push(external);
    }
  }

  flushAssistant();
  flushUser();

  return messages;
}

export function buildCurrentTurnPrompt(view: PlayerView): string {
  const pending = view.pendingAction;
  if (!pending) {
    throw new Error("Cannot build turn prompt when pendingAction is undefined");
  }

  const aliveSeats = view.seats
    .filter((s) => s.alive)
    .map((s) => `${s.seat}号`)
    .join("、");
  const deadSeats = view.seats
    .filter((s) => !s.alive)
    .map((s) => `${s.seat}号`)
    .join("、");

  const lines = [
    `## 当前回合（第 ${view.day} 天 | 阶段：${view.phase}）`,
    `- 存活玩家：${aliveSeats}`,
    `- 已出局玩家：${deadSeats || "无"}`,
    `- 行动指令：${pending.promptHint}`,
    `- 必须调用工具：\`${pending.tool}\``,
  ];

  if (pending.legalTargets && pending.legalTargets.length > 0) {
    lines.push(
      `- 合法目标座位号：[${pending.legalTargets.join(", ")}]${pending.allowNullTarget ? "（或传 null）" : ""}`,
    );
  }

  return lines.join("\n");
}
