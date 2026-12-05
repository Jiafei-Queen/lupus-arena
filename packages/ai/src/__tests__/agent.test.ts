import { describe, expect, it } from "bun:test";
import { MockLanguageModelV1 } from "ai/test";
import type { PlayerView } from "@lupus/protocol";
import {
  buildHistoryMessages,
  buildSystemPrompt,
  buildToolSet,
  decideWithAI,
} from "../index.ts";

function makeSamplePlayerView(): PlayerView {
  return {
    perspective: { scope: "player", seat: 3 },
    gameId: "test-game",
    presetId: "6p-standard",
    day: 1,
    phase: "Night",
    self: {
      seat: 3,
      name: "Seer-AI",
      role: "seer",
      camp: "villagers",
      alive: true,
    },
    seats: [
      { seat: 1, name: "P1", kind: "ai", alive: true },
      { seat: 2, name: "P2", kind: "ai", alive: true },
      { seat: 3, name: "Seer-AI", kind: "ai", alive: true },
      { seat: 4, name: "P4", kind: "ai", alive: true },
      { seat: 5, name: "P5", kind: "ai", alive: true },
      { seat: 6, name: "P6", kind: "ai", alive: true },
    ],
    events: [
      {
        seq: 1,
        day: 0,
        phase: "Setup",
        timestamp: "2026-01-01T00:00:00.000Z",
        visibility: { scope: "public" },
        type: "game_started",
        presetId: "6p-standard",
        seatCount: 6,
        players: [
          { seat: 1, name: "P1", kind: "ai" },
          { seat: 2, name: "P2", kind: "ai" },
          { seat: 3, name: "Seer-AI", kind: "ai" },
          { seat: 4, name: "P4", kind: "ai" },
          { seat: 5, name: "P5", kind: "ai" },
          { seat: 6, name: "P6", kind: "ai" },
        ],
      },
      {
        seq: 2,
        day: 1,
        phase: "Night_WolfChat",
        timestamp: "2026-01-01T00:00:01.000Z",
        visibility: { scope: "public" },
        type: "night_started",
      },
    ],
    pendingAction: {
      seat: 3,
      tool: "seer_check",
      legalTargets: [1, 2, 4, 5, 6],
      promptHint: "第 1 夜预言家查验",
    },
  };
}

describe("@lupus/ai adapter", () => {
  it("exposes only the current legal snake_case tool and builds stable system prompt", () => {
    const view = makeSamplePlayerView();
    const tools = buildToolSet(view.pendingAction!);
    expect(Object.keys(tools)).toEqual(["seer_check"]);

    const sys1 = buildSystemPrompt(view);
    const sys2 = buildSystemPrompt({ ...view, day: 3, phase: "Day_Discuss" });
    expect(sys1).toBe(sys2);

    const history = buildHistoryMessages(view);
    expect(history.length).toBe(1);
    expect(history[0]?.role).toBe("user");
  });

  it("retries on validation failure and succeeds when model corrects target", async () => {
    const view = makeSamplePlayerView();
    let calls = 0;

    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => {
        calls++;
        // First attempt: illegal self-check (seat 3); second attempt: legal check (seat 1)
        const target = calls === 1 ? 3 : 1;
        return {
          text: calls === 1 ? "先查自己试试" : "改查1号",
          toolCalls: [
            {
              toolCallType: "function",
              toolCallId: `call-${calls}`,
              toolName: "seer_check",
              args: JSON.stringify({ target }),
            },
          ],
          finishReason: "tool-calls",
          usage: { promptTokens: 120, completionTokens: 25 },
          rawCall: { rawPrompt: null, rawSettings: {} },
        };
      },
    });

    const audits: string[] = [];
    const decision = await decideWithAI(view, {
      model: mockModel,
      maxRetries: 2,
      validate: (action) => {
        if (action.tool === "seer_check" && action.target === 3) {
          return { ok: false, error: "不能查验自己" };
        }
        return { ok: true };
      },
      fallback: () => ({ tool: "seer_check", target: 2 }),
      onAudit: (a) => audits.push(a.code),
    });

    expect(calls).toBe(2);
    expect(decision.action).toEqual({ tool: "seer_check", target: 1 });
    expect(decision.thought).toBe("改查1号");
    expect(decision.meta?.retries).toBe(1);
    expect(decision.meta?.fallback).toBe(false);
    expect(audits).toEqual(["AI_ACTION_RETRY"]);
  });

  it("falls back safely when retries are exhausted", async () => {
    const view = makeSamplePlayerView();
    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        text: "始终尝试非法目标",
        toolCalls: [
          {
            toolCallType: "function",
            toolCallId: "call-bad",
            toolName: "seer_check",
            args: JSON.stringify({ target: 99 }),
          },
        ],
        finishReason: "tool-calls",
        usage: { promptTokens: 100, completionTokens: 15 },
        rawCall: { rawPrompt: null, rawSettings: {} },
      }),
    });

    const audits: string[] = [];
    const decision = await decideWithAI(view, {
      model: mockModel,
      maxRetries: 1,
      validate: () => ({ ok: false, error: "99号不存在" }),
      fallback: () => ({ tool: "seer_check", target: 1 }),
      onAudit: (a) => audits.push(a.code),
    });

    expect(decision.action).toEqual({ tool: "seer_check", target: 1 });
    expect(decision.meta?.fallback).toBe(true);
    expect(audits).toContain("AI_ACTION_FALLBACK");
  });

  it("excludes raw provider CoT reasoning and keeps only concise assistant text output", async () => {
    const view = makeSamplePlayerView();
    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        reasoning: "Very long English CoT reasoning that must NOT be stored or re-sent...",
        text: "首夜优先查验前置位1号，判断其阵营。",
        toolCalls: [
          {
            toolCallType: "function",
            toolCallId: "call-1",
            toolName: "seer_check",
            args: JSON.stringify({ target: 1 }),
          },
        ],
        finishReason: "tool-calls",
        usage: { promptTokens: 100, completionTokens: 30 },
        rawCall: { rawPrompt: null, rawSettings: {} },
      }),
    });

    const decision = await decideWithAI(view, { model: mockModel });
    expect(decision.thought).toBe("首夜优先查验前置位1号，判断其阵营。");
    expect(decision.thought).not.toContain("English CoT");
  });
});
