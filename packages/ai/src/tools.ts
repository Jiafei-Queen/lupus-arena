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

/**
 * Builds a single-tool ToolSet restricted strictly to the currently legal action.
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
          description: "狼人夜间密聊发言，仅存活狼人队友可见。",
          parameters: z.object({
            message: z
              .string()
              .min(1)
              .describe("给狼队友的简短战术沟通内容（不要过长）。"),
          }),
        }),
      };

    case "wolf_kill":
      return {
        wolf_kill: tool({
          description: `狼人提交今晚击杀目标座位号。${targetsStr}`,
          parameters: z.object({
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
          description: "白天公开发言，所有玩家可见。",
          parameters: z.object({
            message: z
              .string()
              .min(1)
              .describe("你的公开发言内容，包含逻辑分析、站边、怀疑对象或表水。"),
          }),
        }),
      };

    case "cast_vote":
      return {
        cast_vote: tool({
          description: `白天放逐投票，传目标座位号或 null 弃票。${targetsStr}`,
          parameters: z.object({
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
          description: "出局后发表遗言，所有玩家可见。",
          parameters: z.object({
            message: z
              .string()
              .min(1)
              .describe("你的遗言内容，可交代身份、验人/用药信息或推理线索。"),
          }),
        }),
      };
  }
}
