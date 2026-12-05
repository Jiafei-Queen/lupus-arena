import { describe, expect, it } from "bun:test";
import { MockLanguageModelV1 } from "ai/test";
import type { PlayerView } from "@lupus/protocol";
import {
  AIConnectionError,
  buildContextId,
  buildCurrentTurnPrompt,
  buildHistoryMessages,
  buildProviderOptions,
  buildSystemPrompt,
  buildToolSet,
  createExtraBodyFetch,
  decideWithAI,
  resolveRequestHeaders,
  type ConnectionRecoveredEvent,
  type ConnectionWarningEvent,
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
    expect(sys1).toContain("只有 1 次");

    const history = buildHistoryMessages(view);
    expect(history.length).toBe(1);
    expect(history[0]?.role).toBe("user");
  });

  it("includes only seat numbers in prompts without leaking player or model names", () => {
    const view = makeSamplePlayerView();
    view.seats[3] = { seat: 4, name: "玩家", kind: "human", alive: true };
    const startEvent = view.events[0]!;
    if (startEvent.type === "game_started") {
      startEvent.players[3] = { seat: 4, name: "玩家", kind: "human" };
    }

    const sys = buildSystemPrompt(view);
    const historyText = buildHistoryMessages(view)
      .map((m) => String(m.content))
      .join("\n");
    const turn = buildCurrentTurnPrompt(view);
    const combined = `${sys}\n${historyText}\n${turn}`;

    expect(sys).toContain("- 座位号：3 号");
    expect(historyText).toContain("玩家座位：1号、2号、3号、4号、5号、6号。");
    expect(turn).toContain("- 存活玩家：1号、2号、3号、4号、5号、6号");
    expect(combined).not.toContain("Seer-AI");
    expect(combined).not.toContain("玩家)");
    expect(combined).not.toContain("（Seer-AI）");
    expect(combined).not.toContain("P1");
    expect(combined).not.toContain("P4");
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
              args: JSON.stringify({
                thought: calls === 1 ? "先查自己试试" : "改查1号",
                target,
              }),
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
            args: JSON.stringify({
              thought: "首夜优先查验前置位1号，判断其阵营。",
              target: 1,
            }),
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

  it("forwards temperature, topP, reasoningEffort, and resolves CTX_ID placeholders in headers", async () => {
    const view = makeSamplePlayerView();
    let capturedOptions: Record<string, unknown> | undefined;

    const mockModel = new MockLanguageModelV1({
      doGenerate: async (options) => {
        capturedOptions = options as unknown as Record<string, unknown>;
        return {
          text: "查验1号。",
          toolCalls: [
            {
              toolCallType: "function",
              toolCallId: "call-params",
              toolName: "seer_check",
              args: JSON.stringify({ thought: "查验1号。", target: 1 }),
            },
          ],
          finishReason: "tool-calls",
          usage: { promptTokens: 50, completionTokens: 10 },
          rawCall: { rawPrompt: null, rawSettings: {} },
        };
      },
    });

    await decideWithAI(view, {
      model: mockModel,
      modelConfig: {
        provider: "openai",
        modelId: "o4-mini",
        temperature: 0.6,
        topP: 0.9,
        topK: 40,
        maxTokens: 1024,
        presencePenalty: 0.2,
        frequencyPenalty: 0.1,
        seed: 7,
        stopSequences: ["END"],
        reasoningEffort: "medium",
        headers: {
          "X-Session-Id": "{{CTX_ID}}",
          "X-Cache-Key": "lupus/${CTX_ID}",
          "X-Seat": "{SEAT}",
          "X-Game": "{{GAME_ID}}",
        },
      },
    });

    expect(capturedOptions?.temperature).toBe(0.6);
    expect(capturedOptions?.topP).toBe(0.9);
    expect(capturedOptions?.topK).toBe(40);
    expect(capturedOptions?.maxTokens).toBe(1024);
    expect(capturedOptions?.presencePenalty).toBe(0.2);
    expect(capturedOptions?.frequencyPenalty).toBe(0.1);
    expect(capturedOptions?.seed).toBe(7);
    expect(capturedOptions?.stopSequences).toEqual(["END"]);
    expect(capturedOptions?.headers).toEqual({
      "X-Session-Id": "test-game:seat-3",
      "X-Cache-Key": "lupus/test-game:seat-3",
      "X-Seat": "3",
      "X-Game": "test-game",
    });
    expect(capturedOptions?.providerMetadata).toEqual({
      openai: { reasoningEffort: "medium" },
    });

    // Verify extraBody deep-merge & CTX_ID placeholder substitution in fetch wrapper
    let sentBody: Record<string, unknown> | undefined;
    const wrappedFetch = createExtraBodyFetch(
      {
        prompt_cache_key: "{{CTX_ID}}",
        enable_thinking: false,
        nested: { min_p: 0.05, tag: "seat-${SEAT}" },
      },
      { ctxId: "test-game:seat-3", gameId: "test-game", seat: 3 },
      (async (_input: RequestInfo | URL, init?: RequestInit) => {
        sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    );

    await wrappedFetch("https://example.com/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model: "qwen3", nested: { existing: true } }),
    });
    expect(sentBody).toEqual({
      model: "qwen3",
      prompt_cache_key: "test-game:seat-3",
      enable_thinking: false,
      nested: { existing: true, min_p: 0.05, tag: "seat-3" },
    });

    // Verify helper mappings for other providers
    expect(buildContextId("g1", 2)).toBe("g1:seat-2");
    expect(
      resolveRequestHeaders(
        { "X-Ctx": "{CTX_ID}" },
        { ctxId: "g1:seat-2", gameId: "g1", seat: 2 },
      ),
    ).toEqual({ "X-Ctx": "g1:seat-2" });
    expect(
      buildProviderOptions({
        provider: "openai-compatible",
        modelId: "qwen3",
        baseURL: "http://localhost:8000/v1",
        reasoningEffort: "high",
      }),
    ).toEqual({
      "openai-compatible": { reasoningEffort: "high" },
    });
    expect(
      buildProviderOptions({
        provider: "google",
        modelId: "gemini-2.5-flash",
        reasoningEffort: "low",
      }),
    ).toEqual({
      google: { thinkingConfig: { thinkingBudget: 1024 } },
    });
    expect(
      buildProviderOptions({
        provider: "anthropic",
        modelId: "claude-sonnet-4-20250514",
        reasoningEffort: "medium",
      }),
    ).toEqual({
      anthropic: { thinking: { type: "enabled", budgetTokens: 4096 } },
    });
  });

  it("does not hang on streamText error parts and throws AIConnectionError when retries are exhausted", async () => {
    const view = makeSamplePlayerView();
    const mockModel = new MockLanguageModelV1({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({
              type: "error",
              error: new Error("ECONNREFUSED: mock network failure"),
            });
            controller.close();
          },
        }),
        rawCall: { rawPrompt: null, rawSettings: {} },
      }),
    });

    const audits: Array<{ code: string; level: string; message: string }> = [];
    const warnings: ConnectionWarningEvent[] = [];
    const recoveries: ConnectionRecoveredEvent[] = [];

    let caught: unknown;
    try {
      await decideWithAI(view, {
        model: mockModel,
        maxRetries: 1,
        onThoughtDelta: () => {},
        onAudit: (a) => audits.push({ code: a.code, level: a.level, message: a.message }),
        onConnectionWarning: (w) => warnings.push(w),
        onConnectionRecovered: (r) => recoveries.push(r),
        fallback: () => ({ tool: "seer_check", target: 2 }),
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AIConnectionError);
    const connErr = caught as AIConnectionError;
    expect(connErr.seat).toBe(3);
    expect(connErr.attempts).toBe(2);
    expect(connErr.maxRetries).toBe(1);
    expect(connErr.lastError).toContain("ECONNREFUSED");

    expect(warnings.length).toBe(2);
    expect(warnings[0]?.attempt).toBe(1);
    expect(warnings[0]?.willRetry).toBe(true);
    expect(warnings[1]?.attempt).toBe(2);
    expect(warnings[1]?.willRetry).toBe(false);
    expect(recoveries.length).toBe(0);

    expect(
      audits.some(
        (a) => a.code === "AI_CALL_ERROR" && a.message.includes("ECONNREFUSED"),
      ),
    ).toBe(true);
    expect(
      audits.some((a) => a.code === "AI_CONNECTION_EXHAUSTED" && a.level === "error"),
    ).toBe(true);
    expect(audits.some((a) => a.code === "AI_ACTION_FALLBACK")).toBe(false);
  });

  it("emits connection warning on transient failure and recovery once connection succeeds", async () => {
    const view = makeSamplePlayerView();
    let calls = 0;
    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => {
        calls++;
        if (calls === 1) {
          throw new Error("503 Service Unavailable");
        }
        return {
          text: "查验1号。",
          toolCalls: [
            {
              toolCallType: "function",
              toolCallId: "call-recovered",
              toolName: "seer_check",
              args: JSON.stringify({ thought: "查验1号。", target: 1 }),
            },
          ],
          finishReason: "tool-calls",
          usage: { promptTokens: 50, completionTokens: 12 },
          rawCall: { rawPrompt: null, rawSettings: {} },
        };
      },
    });

    const warnings: ConnectionWarningEvent[] = [];
    const recoveries: ConnectionRecoveredEvent[] = [];

    const decision = await decideWithAI(view, {
      model: mockModel,
      maxRetries: 2,
      onConnectionWarning: (w) => warnings.push(w),
      onConnectionRecovered: (r) => recoveries.push(r),
    });

    expect(calls).toBe(2);
    expect(decision.action).toEqual({ tool: "seer_check", target: 1 });
    expect(decision.meta?.retries).toBe(1);
    expect(warnings.length).toBe(1);
    expect(warnings[0]?.willRetry).toBe(true);
    expect(warnings[0]?.error).toContain("503 Service Unavailable");
    expect(recoveries.length).toBe(1);
    expect(recoveries[0]?.seat).toBe(3);
    expect(recoveries[0]?.attempt).toBe(2);
  });

  it("extracts private thought from tool args and strips it from the validated Action", async () => {
    const view = makeSamplePlayerView();
    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        // Forced tool_choice produces empty assistant text and puts thought inside tool args
        text: "",
        toolCalls: [
          {
            toolCallType: "function",
            toolCallId: "call-thought-arg",
            toolName: "seer_check",
            args: JSON.stringify({
              thought: "首夜先查验1号，判断前置位阵营。",
              target: 1,
            }),
          },
        ],
        finishReason: "tool-calls",
        usage: { promptTokens: 80, completionTokens: 20 },
        rawCall: { rawPrompt: null, rawSettings: {} },
      }),
    });

    const decision = await decideWithAI(view, { model: mockModel });
    expect(decision.thought).toBe("首夜先查验1号，判断前置位阵营。");
    expect(decision.action).toEqual({ tool: "seer_check", target: 1 });
    expect("thought" in decision.action).toBe(false);
  });

  it("parses and cleans multi-message chatroom arrays for day_speak", async () => {
    const view: PlayerView = {
      ...makeSamplePlayerView(),
      phase: "Day_Discuss",
      pendingAction: {
        seat: 3,
        tool: "day_speak",
        turnMessageCount: 0,
        maxTurnMessages: 8,
        promptHint: "第 1 天公开发言",
      },
    };

    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        text: "",
        toolCalls: [
          {
            toolCallType: "function",
            toolCallId: "call-day-speak",
            toolName: "day_speak",
            args: JSON.stringify({
              thought: "我是预言家，先简短报验人。",
              messages: ["  我跳预言家，昨晚验的1号查杀  ", "   ", "今天先出1号，过"],
            }),
          },
        ],
        finishReason: "tool-calls",
        usage: { promptTokens: 80, completionTokens: 25 },
        rawCall: { rawPrompt: null, rawSettings: {} },
      }),
    });

    const decision = await decideWithAI(view, { model: mockModel });
    expect(decision.thought).toBe("我是预言家，先简短报验人。");
    expect(decision.action).toEqual({
      tool: "day_speak",
      messages: ["我跳预言家，昨晚验的1号查杀", "今天先出1号，过"],
    });
  });
});
