import { describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GameRunner,
  HumanPlayerController,
  JsonlEventStore,
  readJsonlReplay,
  ScriptedPlayerController,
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
});
