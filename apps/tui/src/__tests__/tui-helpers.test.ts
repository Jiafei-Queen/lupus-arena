import { describe, expect, test } from "bun:test";
import { GameRunner, MemoryEventStore } from "@lupus/runtime";
import { discoverLineupProfiles } from "../config.ts";
import { createDemoBotController } from "../demo-bot.ts";
import { extractSeatThoughts, formatEvent } from "../format.ts";
import {
  buildSystemTheme,
  nextThemeId,
  resolveThemeId,
  THEME_IDS,
  THEMES,
} from "../theme.ts";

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
      .map((ev) => formatEvent(ev))
      .filter((x) => x !== null);
    expect(formatted.length).toBeGreaterThan(10);
    expect(formatted[formatted.length - 1]?.category).toBe("divider");
    expect(formatted[formatted.length - 1]?.tag).toContain("终局");

    const seat1Thoughts = extractSeatThoughts(finalView.events, 1);
    expect(seat1Thoughts.length).toBeGreaterThan(0);
  });

  test("resolves Catppuccin, system, and built-in theme aliases and cycles cleanly", () => {
    expect(resolveThemeId("system")).toBe("system");
    expect(resolveThemeId("terminal")).toBe("system");
    expect(resolveThemeId("mocha")).toBe("catppuccin-mocha");
    expect(resolveThemeId("Catppuccin Macchiato")).toBe("catppuccin-macchiato");
    expect(resolveThemeId("frappé")).toBe("catppuccin-frappe");
    expect(resolveThemeId("tokyo-night")).toBe("tokyo-night");
    expect(resolveThemeId("gruvbox")).toBe("gruvbox-dark");
    expect(resolveThemeId("rose-pine")).toBe("rose-pine");
    expect(resolveThemeId("unknown")).toBe("lupus");

    let cur = THEME_IDS[0]!;
    for (let i = 0; i < THEME_IDS.length; i++) {
      expect(THEMES[cur].roles.werewolf.length).toBeGreaterThan(0);
      expect(THEMES[cur].roleTint.werewolf.length).toBeGreaterThan(0);
      expect(THEMES[cur].accentTint.gold.length).toBeGreaterThan(0);
      expect(THEMES[cur].bg.nightTint.length).toBeGreaterThan(0);
      expect(THEMES[cur].bg.dayTint.length).toBeGreaterThan(0);
      expect(THEMES[cur].bg.thoughtTint.length).toBeGreaterThan(0);
      cur = nextThemeId(cur, 1);
    }
    expect(cur).toBe(THEME_IDS[0]!);

    const sysFallback = buildSystemTheme(null);
    expect(sysFallback.bg.canvas).toBe("transparent");

    const sysDetected = buildSystemTheme({
      defaultBackground: "#1e1e2e",
      defaultForeground: "#cdd6f4",
      palette: [
        "#45475a",
        "#f38ba8",
        "#a6e3a1",
        "#f9e2af",
        "#89b4fa",
        "#cba6f7",
      ],
      cursorColor: null,
      mouseForeground: null,
      mouseBackground: null,
      tekForeground: null,
      tekBackground: null,
      highlightBackground: null,
      highlightForeground: null,
    });
    expect(sysDetected.bg.canvas).toBe("transparent");
    expect(sysDetected.roles.werewolf).toBe("#f38ba8");
    expect(sysDetected.bg.panel).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});
