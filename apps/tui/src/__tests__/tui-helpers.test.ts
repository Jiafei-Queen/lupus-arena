import { describe, expect, test } from "bun:test";
import { GameRunner, MemoryEventStore } from "@lupus/runtime";
import { discoverLineupProfiles } from "../config.ts";
import { createDemoBotController } from "../demo-bot.ts";
import { extractSeatThoughts, formatEvent } from "../format.ts";

describe("@lupus/tui helpers & demo bot", () => {
  test("discoverLineupProfiles always includes demo profile", () => {
    const profiles = discoverLineupProfiles();
    expect(profiles.length).toBeGreaterThanOrEqual(1);
    expect(profiles[0]?.id).toBe("demo");
    expect(profiles[0]?.mode).toBe("demo");
  });

  test("6p demo bots complete a full game with streamed thoughts and formatted events", async () => {
    const controllers = Array.from({ length: 6 }, (_, i) =>
      createDemoBotController(i + 1, `Demo-${i + 1}`, 0),
    );
    const runner = new GameRunner({
      game: { gameId: "tui-demo-test", presetId: "6p-standard", seed: 2026 },
      controllers,
      store: new MemoryEventStore(),
    });

    let deltaCount = 0;
    runner.subscribe((ev) => {
      if (ev.type === "thought_delta") deltaCount++;
    });

    const finalView = await runner.run({ maxSteps: 200 });
    expect(finalView.phase).toBe("GameOver");
    expect(finalView.winner).toBeDefined();
    expect(deltaCount).toBeGreaterThan(0);

    const formatted = finalView.events
      .map(formatEvent)
      .filter((x) => x !== null);
    expect(formatted.length).toBeGreaterThan(10);
    expect(formatted[formatted.length - 1]?.tag).toBe("终局");

    const seat1Thoughts = extractSeatThoughts(finalView.events, 1);
    expect(seat1Thoughts.length).toBeGreaterThan(0);
  });
});
