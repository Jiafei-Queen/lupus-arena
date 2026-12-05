import { tool, type CoreTool } from "ai";
import { z } from "zod";
import type { PendingAction, ToolName } from "@lupus/protocol";

export const SUPPORTED_TOOLS: readonly ToolName[] = [
  "wolf_chat",
  "wolf_kill",
  "seer_check",
  "witch_act",
  "hunter_shoot",
  "day_speak",
  "cast_vote",
  "last_words",
] as const;

const thoughtSchema = z
  .string()
  .min(1)
  .describe(
    "【仅自己与上帝可见的内心独白】用 2~5 句简明中文写下你本回合的真实推理、怀疑对象、伪装策略或行动意图。其他玩家绝对看不到此字段。",
  );

/**
 * Builds a single-tool ToolSet restricted strictly to the currently legal action.
 * Every tool includes `thought` as its first parameter so models reliably emit
 * concise Chinese private reasoning even under forced `toolChoice`, without
 * ever leaking private thoughts into public `message` fields.
 * All tool names follow lowercase snake_case matching @lupus/protocol.
 */
export function buildToolSet(
  pending: PendingAction,
): Record<string, CoreTool> {
  const targetsStr =
    pending.legalTargets && pending.legalTargets.length > 0
      ? `合法可选座位号: [${pending.legalTargets.join(", ")}]`
      : "";

  switch (pending.tool) {
    case "wolf_chat":
      return {
        wolf_chat: tool({
          description: "狼人夜间密聊发言（仅存活狼人队友可见，每夜通常每人仅此一次发言机会，说完即落刀）。",
          parameters: z.object({
            thought: thoughtSchema,
            messages: z
              .array(z.string())
              .min(1)
              .max(3)
              .describe(
                "给狼队友的 1~3 条简短口语消息（像群聊连发短句，每条约 8~35 字，直接说刀谁或怎么打）。",
              ),
          }),
        }),
      };

    case "wolf_kill":
      return {
        wolf_kill: tool({
          description: `狼人提交今晚击杀目标座位号。${targetsStr}`,
          parameters: z.object({
            thought: thoughtSchema,
            target: z
              .number()
              .int()
              .positive()
              .describe(`今晚要击杀的玩家座位号。${targetsStr}`),
          }),
        }),
      };

    case "seer_check":
      return {
        seer_check: tool({
          description: `预言家查验一名存活玩家的阵营（好人/狼人）。${targetsStr}`,
          parameters: z.object({
            thought: thoughtSchema,
            target: z
              .number()
              .int()
              .positive()
              .describe(`要查验的玩家座位号。${targetsStr}`),
          }),
        }),
      };

    case "witch_act": {
      const opts = pending.witchOptions;
      const details: string[] = [];
      if (opts?.canSave && opts.saveTarget !== null) {
        details.push(`可选择 "save" 救下 ${opts.saveTarget} 号`);
      } else {
        details.push('当前不可选择 "save"');
      }
      if (opts?.canPoison && opts.poisonTargets.length > 0) {
        details.push(
          `可选择 "poison" 毒杀以下座位之一: [${opts.poisonTargets.join(", ")}]`,
        );
      } else {
        details.push('当前不可选择 "poison"');
      }
      details.push('也可选择 "pass" 跳过');

      return {
        witch_act: tool({
          description: `女巫夜间行动（同夜不可双药）。${details.join("；")}。`,
          parameters: z.object({
            thought: thoughtSchema,
            decision: z
              .enum(["save", "poison", "pass"])
              .describe('行动决策："save" 使用解药、"poison" 使用毒药、"pass" 跳过。'),
            target: z
              .number()
              .int()
              .positive()
              .optional()
              .describe('当 decision 为 "poison" 时必填目标座位号；其他情况可省略。'),
          }),
        }),
      };
    }

    case "hunter_shoot":
      return {
        hunter_shoot: tool({
          description: `猎人出局开枪，带走一名存活玩家或传 null 放弃开枪。${targetsStr}`,
          parameters: z.object({
            thought: thoughtSchema,
            target: z
              .number()
              .int()
              .positive()
              .nullable()
              .describe(`要开枪带走的座位号，或 null 放弃开枪。${targetsStr}`),
          }),
        }),
      };

    case "day_speak":
      return {
        day_speak: tool({
          description: "白天公开发言（今天每人仅此一次发言机会，全员说完直接投票），所有玩家可见。系统会把 messages 里的每条短句按聊天室节奏依次发出。",
          parameters: z.object({
            thought: thoughtSchema,
            messages: z
              .array(z.string())
              .min(1)
              .max(4)
              .describe(
                "【所有玩家可见的公开发言】按聊天室习惯拆成 1~4 条短句发送（每条约 8~40 字，总计约 20~90 字），口语自然、不写报告体、不用“X号发言”开头。严禁在此字段写内心独白、严禁暴露狼人身份或狼队计划！",
              ),
          }),
        }),
      };

    case "cast_vote":
      return {
        cast_vote: tool({
          description: `白天放逐投票，传目标座位号或 null 弃票。${targetsStr}`,
          parameters: z.object({
            thought: thoughtSchema,
            target: z
              .number()
              .int()
              .positive()
              .nullable()
              .describe(`要投票放逐的玩家座位号，或 null 弃票。${targetsStr}`),
          }),
        }),
      };

    case "last_words":
      return {
        last_words: tool({
          description: "出局后发表遗言，所有玩家可见。系统会把 messages 里的每条短句依次发出。",
          parameters: z.object({
            thought: thoughtSchema,
            messages: z
              .array(z.string())
              .min(1)
              .max(4)
              .describe(
                "【所有玩家可见的公开遗言】拆成 1~4 条简短口语消息交代身份、信息或怀疑对象（每条约 10~45 字，不写小作文）。严禁在此字段写内心独白！",
              ),
          }),
        }),
      };
  }
}
