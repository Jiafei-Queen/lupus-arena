import { describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AIConnectionError,
  AIPlayerController,
  GameRunner,
  HumanPlayerController,
  JsonlEventStore,
  readJsonlReplay,
  ScriptedPlayerController,
  type RuntimeEvent,
} from "../index.ts";

describe("@lupus/runtime GameRunner & JsonlEventStore", () => {
  it("runs a complete 6p-standard game with mixed human + scripted controllers and writes JSONL replay", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "lupus-replay-"));
    try {
      const store = new JsonlEventStore({ dir: tempDir, gameId: "e2e-6p" });

      const human = new HumanPlayerController({
        seat: 1,
        label: "Human-1",
        onPrompt: (req) => {
          // Automatically respond as a human player via the HumanPromptRequest callback
          const p = req.view.pendingAction!;
          let action;
          switch (p.tool) {
            case "wolf_chat":
              action = { tool: "wolf_chat" as const, message: "人类狼人密聊" };
              break;
            case "wolf_kill":
              action = { tool: "wolf_kill" as const, target: p.legalTargets![0]! };
              break;
            case "seer_check":
              action = { tool: "seer_check" as const, target: p.legalTargets![0]! };
              break;
            case "witch_act":
              action = { tool: "witch_act" as const, decision: "pass" as const };
              break;
            case "day_speak":
              action = { tool: "day_speak" as const, message: "我是人类1号，我过。" };
              break;
            case "cast_vote":
              action = { tool: "cast_vote" as const, target: p.legalTargets![0] ?? null };
              break;
            case "last_words":
              action = { tool: "last_words" as const, message: "人类1号遗言" };
              break;
            case "hunter_shoot":
              action = { tool: "hunter_shoot" as const, target: null };
              break;
          }
          const result = req.submit({ thought: "人类思考", action });
          expect(result.ok).toBe(true);
        },
      });

      const scripted = [2, 3, 4, 5, 6].map(
        (seat) =>
          new ScriptedPlayerController({
            seat,
            label: `Bot-${seat}`,
            handler: (view, ctx) => {
              const p = view.pendingAction!;
              if (p.tool === "cast_vote" && p.legalTargets && p.legalTargets.length > 0) {
                return {
                  thought: "投第一个目标",
                  action: { tool: "cast_vote", target: p.legalTargets[0]! },
                };
              }
              return {
                thought: "默认行动",
                action: ctx.fallback(),
              };
            },
          }),
      );

      const runner = new GameRunner({
        game: {
          gameId: "e2e-6p",
          presetId: "6p-standard",
          seed: 2026,
        },
        controllers: [human, ...scripted],
        store,
      });

      let eventCount = 0;
      const unsub = runner.subscribe((ev) => {
        if (ev.type === "game_event") eventCount++;
      });

      const finalView = await runner.run({ maxSteps: 200 });
      unsub();

      expect(finalView.phase).toBe("GameOver");
      expect(finalView.winner).toBeDefined();
      expect(eventCount).toBe(finalView.events.length);

      // Verify JSONL replay round-trip
      const replay = await readJsonlReplay(store.filePath);
      expect(replay.meta.gameId).toBe("e2e-6p");
      expect(replay.meta.presetId).toBe("6p-standard");
      expect(replay.meta.seed).toBe(2026);
      expect(replay.events.length).toBe(finalView.events.length);
      expect(replay.events.at(-1)?.type).toBe("game_over");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("runs a complete 9p-standard game to GameOver", async () => {
    const controllers = Array.from({ length: 9 }, (_, i) => {
      const seat = i + 1;
      return new ScriptedPlayerController({
        seat,
        label: `Bot-${seat}`,
        handler: (view, ctx) => {
          const p = view.pendingAction!;
          if (p.tool === "cast_vote" && p.legalTargets && p.legalTargets.length > 0) {
            return {
              action: { tool: "cast_vote", target: p.legalTargets[0]! },
            };
          }
          if (p.tool === "hunter_shoot" && p.legalTargets && p.legalTargets.length > 0) {
            return {
              action: { tool: "hunter_shoot", target: p.legalTargets[0]! },
            };
          }
          return { action: ctx.fallback() };
        },
      });
    });

    const runner = new GameRunner({
      game: {
        gameId: "e2e-9p",
        presetId: "9p-standard",
        seed: 999,
      },
      controllers,
    });

    const finalView = await runner.run({ maxSteps: 300 });
    expect(finalView.phase).toBe("GameOver");
    expect(finalView.winner).toBeDefined();
  });

  it("paces AI multi-message speeches at intervals and supports human multi-message pass-mic", async () => {
    const speechTimestamps: number[] = [];
    const emittedWolfChats: Array<{ seat: number; message: string }> = [];

    const human = new HumanPlayerController({
      seat: 1,
      label: "Human-1",
      onPrompt: (req) => {
        const p = req.view.pendingAction!;
        if (p.tool === "wolf_chat") {
          const count = p.turnMessageCount ?? 0;
          if (count === 0) {
            req.submit({ action: { tool: "wolf_chat", message: "第一句", done: false } });
          } else if (count === 1) {
            req.submit({ action: { tool: "wolf_chat", message: "第二句", done: false } });
          } else {
            req.submit({ action: { tool: "wolf_chat", done: true } });
          }
          return;
        }
        req.submit({
          action:
            p.tool === "wolf_kill"
              ? { tool: "wolf_kill", target: p.legalTargets![0]! }
              : { tool: "day_speak", message: "过" },
        });
      },
    });

    const bot2 = new ScriptedPlayerController({
      seat: 2,
      label: "Bot-2",
      handler: (view, ctx) => {
        if (view.pendingAction?.tool === "wolf_chat") {
          return {
            thought: "只记录一次思考",
            action: {
              tool: "wolf_chat",
              messages: ["收到", "今晚就刀5号"],
            },
          };
        }
        return { action: ctx.fallback() };
      },
    });

    const others = [3, 4, 5, 6].map(
      (seat) => new ScriptedPlayerController({ seat, label: `Bot-${seat}` }),
    );

    const runner = new GameRunner({
      game: {
        gameId: "chatroom-pacing",
        presetId: "6p-standard",
        fixedRoles: ["werewolf", "werewolf", "seer", "witch", "villager", "villager"],
        seed: 123,
      },
      controllers: [human, bot2, ...others],
      speechIntervalMs: 60,
    });

    runner.subscribe((ev) => {
      if (ev.type === "game_event" && ev.event.type === "wolf_chat") {
        emittedWolfChats.push({ seat: ev.event.seat, message: ev.event.message });
        if (ev.event.seat === 2) {
          speechTimestamps.push(Date.now());
        }
      }
    });

    // Seat 1 sends 3 steps (msg1 done:false, msg2 done:false, pass done:true), then seat 2 sends batched 2 msgs
    await runner.stepOnce();
    await runner.stepOnce();
    await runner.stepOnce();
    await runner.stepOnce();

    expect(emittedWolfChats).toEqual([
      { seat: 1, message: "第一句" },
      { seat: 1, message: "第二句" },
      { seat: 2, message: "收到" },
      { seat: 2, message: "今晚就刀5号" },
    ]);
    expect(speechTimestamps.length).toBe(2);
    expect(speechTimestamps[1]! - speechTimestamps[0]!).toBeGreaterThanOrEqual(30);

    // Seat 2's private thought should only be recorded once for the batched turn
    const seat2Thoughts = runner
      .getGodView()
      .events.filter((e) => e.type === "player_thought" && e.seat === 2);
    expect(seat2Thoughts.length).toBe(1);
    expect(runner.getGodView().phase).toBe("Night_WolfKill");
  });

  it("broadcasts connection_warning and connection_ok live, and stops game + aborts concurrent siblings when retries are exhausted", async () => {
    const timeline: RuntimeEvent[] = [];
    let siblingAborted = false;

    const wolf1 = new ScriptedPlayerController({
      seat: 1,
      label: "Wolf-1",
      handler: async (view, ctx) => {
        if (view.pendingAction?.tool === "wolf_chat") {
          ctx.onConnectionWarning?.({
            seat: 1,
            model: "test/model",
            attempt: 1,
            maxAttempts: 3,
            maxRetries: 2,
            willRetry: true,
            error: "502 Bad Gateway",
            timestamp: "2026-01-01T00:00:00.000Z",
          });
          ctx.onConnectionRecovered?.({
            seat: 1,
            model: "test/model",
            attempt: 2,
            timestamp: "2026-01-01T00:00:01.000Z",
          });
          return { action: { tool: "wolf_chat", message: "恢复后正常密谈" } };
        }
        // In concurrent Night_WolfKill, fail with AIConnectionError
        ctx.onConnectionWarning?.({
          seat: 1,
          model: "test/model",
          attempt: 3,
          maxAttempts: 3,
          maxRetries: 2,
          willRetry: false,
          error: "HTTP 401 Invalid credential",
          timestamp: "2026-01-01T00:00:02.000Z",
        });
        ctx.onAudit?.({
          level: "error",
          code: "AI_CONNECTION_EXHAUSTED",
          message: "1号连接连续失败，已超出最大重试次数",
        });
        throw new AIConnectionError({
          seat: 1,
          model: "test/model",
          attempts: 3,
          maxRetries: 2,
          lastError: "HTTP 401 Invalid credential",
        });
      },
    });

    const wolf2 = new ScriptedPlayerController({
      seat: 2,
      label: "Wolf-2",
      handler: async (view, ctx) => {
        if (view.pendingAction?.tool === "wolf_chat") {
          return { action: { tool: "wolf_chat", message: "收到" } };
        }
        // Wait until aborted by sibling failure in concurrent Night_WolfKill
        return new Promise((_resolve, reject) => {
          ctx.abortSignal?.addEventListener(
            "abort",
            () => {
              siblingAborted = true;
              reject(new Error("Aborted"));
            },
            { once: true },
          );
        });
      },
    });

    const others = [3, 4, 5, 6].map(
      (seat) => new ScriptedPlayerController({ seat, label: `Bot-${seat}` }),
    );

    const runner = new GameRunner({
      game: {
        gameId: "conn-stop-test",
        presetId: "6p-standard",
        fixedRoles: ["werewolf", "werewolf", "seer", "witch", "villager", "villager"],
        seed: 77,
      },
      controllers: [wolf1, wolf2, ...others],
    });

    runner.subscribe((ev) => timeline.push(ev));

    let caught: unknown;
    try {
      await runner.run({ maxSteps: 20 });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AIConnectionError);
    expect(runner.isStopped).toBe(true);
    expect(runner.isFinished).toBe(false);
    expect(siblingAborted).toBe(true);
    expect(await runner.stepOnce()).toBe(false);

    expect(timeline.some((e) => e.type === "connection_warning" && e.warning.willRetry)).toBe(true);
    expect(timeline.some((e) => e.type === "connection_ok" && e.info.seat === 1)).toBe(true);
    expect(
      timeline.some(
        (e) =>
          e.type === "game_stopped" &&
          e.code === "AI_CONNECTION_EXHAUSTED" &&
          e.seat === 1,
      ),
    ).toBe(true);

    // Exhaustion audit event was still flushed to game state before stopping
    const exhaustedAudits = runner
      .getGodView()
      .events.filter((e) => e.type === "audit_log" && e.code === "AI_CONNECTION_EXHAUSTED");
    expect(exhaustedAudits.length).toBe(1);
  });

  it("supports hot-updating AIPlayerController configuration without recreating the controller", () => {
    const ctrl = new AIPlayerController({
      seat: 3,
      label: "Model-A",
      modelConfig: {
        provider: "openai",
        modelId: "gpt-4.1-mini",
        temperature: 0.7,
      },
      persona: "谨慎冷静",
      maxRetries: 2,
    });

    expect(ctrl.label).toBe("Model-A");
    expect(ctrl.getConfig().modelConfig?.modelId).toBe("gpt-4.1-mini");
    expect(ctrl.getConfig().modelConfig?.temperature).toBe(0.7);
    expect(ctrl.getConfig().persona).toBe("谨慎冷静");
    expect(ctrl.getConfig().maxRetries).toBe(2);

    ctrl.updateConfig({
      modelConfig: {
        provider: "anthropic",
        modelId: "claude-sonnet-4-20250514",
        temperature: 0.3,
      },
      persona: "激进悍跳",
      maxRetries: 4,
    });

    // Seat identity stays stable while runtime config hot-updates
    expect(ctrl.seat).toBe(3);
    expect(ctrl.label).toBe("Model-A");
    expect(ctrl.getConfig().modelConfig?.provider).toBe("anthropic");
    expect(ctrl.getConfig().modelConfig?.modelId).toBe("claude-sonnet-4-20250514");
    expect(ctrl.getConfig().modelConfig?.temperature).toBe(0.3);
    expect(ctrl.getConfig().persona).toBe("激进悍跳");
    expect(ctrl.getConfig().maxRetries).toBe(4);
  });
});
