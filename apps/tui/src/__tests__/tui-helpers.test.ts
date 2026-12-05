import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GameRunner, MemoryEventStore } from "@lupus/runtime";
import { createFixedScrollAccel } from "../components/ui.tsx";
import {
  DEFAULT_TUI_SETTINGS,
  discoverLineupProfiles,
  getProfilesConfigPath,
  getTuiConfigPath,
  loadTuiSettings,
  MAX_CHAT_INPUT_HEIGHT,
  MAX_FEED_HEIGHT,
  MAX_MESSAGE_WIDTH,
  MAX_SCROLL_LINES,
  MAX_SIDEBAR_SPLIT_PERCENT,
  MAX_SIDEBAR_WIDTH,
  MIN_CHAT_INPUT_HEIGHT,
  MIN_FEED_HEIGHT,
  MIN_MESSAGE_WIDTH,
  MIN_SCROLL_LINES,
  MIN_SIDEBAR_SPLIT_PERCENT,
  MIN_SIDEBAR_WIDTH,
  saveTuiSettings,
} from "../config.ts";
import { createDemoBotController } from "../demo-bot.ts";
import {
  appendConnectionWarning,
  clearConnectionWarningsForSeat,
  extractSeatThoughts,
  formatElapsedSeconds,
  formatEvent,
  formatRunningActivity,
} from "../format.ts";
import {
  buildSystemTheme,
  DAY_NIGHT_THEME_MODES,
  DAY_THEMES,
  getContrastRatio,
  getRelativeLuminance,
  nextDayNightThemeMode,
  nextThemeId,
  resolveDayNightThemeMode,
  resolvePhaseTheme,
  resolvePhaseTone,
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

  test("resolves day/night phase tones and shifts theme lightness with accessible contrast across all themes", () => {
    expect(resolvePhaseTone("Setup")).toBe("neutral");
    expect(resolvePhaseTone("GameOver")).toBe("neutral");
    expect(resolvePhaseTone("Night")).toBe("night");
    expect(resolvePhaseTone("Night_WolfChat")).toBe("night");
    expect(resolvePhaseTone("Night_Witch")).toBe("night");
    expect(resolvePhaseTone("Dawn_Hunter")).toBe("day");
    expect(resolvePhaseTone("Dawn_LastWords")).toBe("day");
    expect(resolvePhaseTone("Day_Discuss")).toBe("day");
    expect(resolvePhaseTone("Day_Vote")).toBe("day");
    expect(resolvePhaseTone("Night_Witch", "dawn_announced")).toBe("day");
    expect(resolvePhaseTone("Day_Vote", "night_started")).toBe("night");
    expect(resolvePhaseTone("Day_Vote", "game_over")).toBe("neutral");

    expect(resolveDayNightThemeMode("contrast")).toBe("contrast");
    expect(resolveDayNightThemeMode("subtle")).toBe("subtle");
    expect(resolveDayNightThemeMode("soft")).toBe("subtle");
    expect(resolveDayNightThemeMode("off")).toBe("off");
    expect(resolveDayNightThemeMode("disabled")).toBe("off");
    expect(resolveDayNightThemeMode("unknown")).toBe("contrast");

    let mode = DAY_NIGHT_THEME_MODES[0]!;
    for (let i = 0; i < DAY_NIGHT_THEME_MODES.length; i++) {
      mode = nextDayNightThemeMode(mode, 1);
    }
    expect(mode).toBe(DAY_NIGHT_THEME_MODES[0]!);

    // Every built-in theme has distinct light-day vs dark-night contrast and readable ink/accents
    for (const id of THEME_IDS) {
      if (id === "system") continue;
      const base = THEMES[id];
      const dayContrast = resolvePhaseTheme(id, "day", "contrast");
      const nightContrast = resolvePhaseTheme(id, "night", "contrast");
      const daySubtle = resolvePhaseTheme(id, "day", "subtle");
      const nightSubtle = resolvePhaseTheme(id, "night", "subtle");
      const dayOff = resolvePhaseTheme(id, "day", "off");

      expect(dayContrast).toEqual(DAY_THEMES[id]);
      expect(dayOff).toEqual(base);

      const baseLum = getRelativeLuminance(base.bg.panel)!;
      const dayContrastLum = getRelativeLuminance(dayContrast.bg.panel)!;
      const nightContrastLum = getRelativeLuminance(nightContrast.bg.panel)!;
      const daySubtleLum = getRelativeLuminance(daySubtle.bg.panel)!;
      const nightSubtleLum = getRelativeLuminance(nightSubtle.bg.panel)!;

      expect(dayContrastLum).toBeGreaterThan(0.65);
      expect(nightContrastLum).toBeLessThan(0.06);
      expect(dayContrastLum - nightContrastLum).toBeGreaterThan(0.6);
      expect(daySubtleLum).toBeGreaterThan(baseLum);
      expect(baseLum).toBeGreaterThan(nightSubtleLum);

      // Primary ink contrast on panel must stay crisp in both day and night
      expect(getContrastRatio(dayContrast.ink.primary, dayContrast.bg.panel)!).toBeGreaterThan(6.5);
      expect(getContrastRatio(nightContrast.ink.primary, nightContrast.bg.panel)!).toBeGreaterThan(6.5);
      expect(getContrastRatio(daySubtle.ink.primary, daySubtle.bg.panel)!).toBeGreaterThan(5.5);

      // Daylight accents must stay readable both on light panel and behind light inverse ink
      for (const accent of Object.values(dayContrast.accent)) {
        expect(getContrastRatio(accent, dayContrast.bg.panel)!).toBeGreaterThan(3.4);
        expect(getContrastRatio(accent, dayContrast.ink.inverse)!).toBeGreaterThan(3.8);
      }
    }

    // System theme with dark terminal synthesizes light day and dark night
    const darkTerminal = {
      defaultBackground: "#1e1e2e",
      defaultForeground: "#cdd6f4",
      palette: ["#45475a", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#cba6f7"],
      cursorColor: null,
      mouseForeground: null,
      mouseBackground: null,
      tekForeground: null,
      tekBackground: null,
      highlightBackground: null,
      highlightForeground: null,
    };
    const sysDarkDay = resolvePhaseTheme("system", "day", "contrast", darkTerminal);
    const sysDarkNight = resolvePhaseTheme("system", "night", "contrast", darkTerminal);
    expect(getRelativeLuminance(sysDarkDay.bg.panel)!).toBeGreaterThan(0.6);
    expect(getRelativeLuminance(sysDarkNight.bg.panel)!).toBeLessThan(0.08);
    expect(getContrastRatio(sysDarkDay.ink.primary, sysDarkDay.bg.panel)!).toBeGreaterThan(6.5);

    // System theme with light terminal synthesizes dark night and preserves light day
    const lightTerminal = {
      ...darkTerminal,
      defaultBackground: "#eff1f5",
      defaultForeground: "#4c4f69",
    };
    const sysLightDay = resolvePhaseTheme("system", "day", "contrast", lightTerminal);
    const sysLightNight = resolvePhaseTheme("system", "night", "contrast", lightTerminal);
    expect(getRelativeLuminance(sysLightDay.bg.panel)!).toBeGreaterThan(0.6);
    expect(getRelativeLuminance(sysLightNight.bg.panel)!).toBeLessThan(0.08);
    expect(getContrastRatio(sysLightNight.ink.primary, sysLightNight.bg.panel)!).toBeGreaterThan(6.5);

    // System fallback without OSC still transitions between light day and dark night
    const sysFallbackDay = resolvePhaseTheme("system", "day", "contrast", null);
    const sysFallbackNight = resolvePhaseTheme("system", "night", "contrast", null);
    expect(getRelativeLuminance(sysFallbackDay.bg.panel)!).toBeGreaterThan(0.65);
    expect(getRelativeLuminance(sysFallbackNight.bg.panel)!).toBeLessThan(0.06);
  });

  test("resolves cross-platform tui.json and profiles.json paths (POSIX & Windows %APPDATA%)", () => {
    expect(
      getTuiConfigPath("linux", { HOME: "/home/alice" }, "/home/alice"),
    ).toBe(join("/home/alice", ".config", "lupus", "tui.json"));
    expect(
      getProfilesConfigPath("linux", { HOME: "/home/alice" }, "/home/alice"),
    ).toBe(join("/home/alice", ".config", "lupus", "profiles.json"));

    expect(
      getTuiConfigPath(
        "linux",
        { HOME: "/home/alice", XDG_CONFIG_HOME: "/home/alice/.xdg" },
        "/home/alice",
      ),
    ).toBe(join("/home/alice/.xdg", "lupus", "tui.json"));
    expect(
      getProfilesConfigPath(
        "linux",
        { HOME: "/home/alice", XDG_CONFIG_HOME: "/home/alice/.xdg" },
        "/home/alice",
      ),
    ).toBe(join("/home/alice/.xdg", "lupus", "profiles.json"));

    expect(
      getTuiConfigPath(
        "win32",
        { APPDATA: "C:\\Users\\Alice\\AppData\\Roaming" },
        "C:\\Users\\Alice",
      ),
    ).toBe(join("C:\\Users\\Alice\\AppData\\Roaming", "lupus", "tui.json"));
    expect(
      getProfilesConfigPath(
        "win32",
        { APPDATA: "C:\\Users\\Alice\\AppData\\Roaming" },
        "C:\\Users\\Alice",
      ),
    ).toBe(join("C:\\Users\\Alice\\AppData\\Roaming", "lupus", "profiles.json"));

    expect(
      getTuiConfigPath("win32", {}, "C:\\Users\\Alice"),
    ).toBe(join("C:\\Users\\Alice", "AppData", "Roaming", "lupus", "tui.json"));
    expect(
      getProfilesConfigPath("win32", {}, "C:\\Users\\Alice"),
    ).toBe(join("C:\\Users\\Alice", "AppData", "Roaming", "lupus", "profiles.json"));
  });

  test("keeps tui.json settings separate from profiles.json and validates values", () => {
    const dir = mkdtempSync(join(tmpdir(), "lupus-tui-config-"));
    const tuiPath = join(dir, "nested", "tui.json");
    const profilesPath = join(dir, "nested", "profiles.json");
    const prevEnvTheme = process.env.LUPUS_THEME;
    const prevEnvDayNight = process.env.LUPUS_DAY_NIGHT_THEME;
    delete process.env.LUPUS_THEME;
    delete process.env.LUPUS_DAY_NIGHT_THEME;

    try {
      // Missing tui.json falls back to defaults
      expect(loadTuiSettings(tuiPath)).toEqual(DEFAULT_TUI_SETTINGS);

      // Persist TUI settings into tui.json
      saveTuiSettings(
        {
          presetId: "9p-standard",
          mode: "human",
          humanSeat: 8,
          profileId: "custom:deepseek",
          theme: "tokyo-night",
          dayNightTheme: "subtle",
          saveReplay: false,
          messageWidth: 96,
          messageAlign: "center",
          scrollLines: 5,
          sidebarPosition: "right",
          sidebarWidth: 42,
          sidebarSplitPercent: 35,
          chatInputHeight: 5,
          feedHeight: 24,
        },
        tuiPath,
      );

      // Write model/provider config into profiles.json separately
      writeFileSync(
        profilesPath,
        JSON.stringify(
          {
            defaults: { headers: { "x-test": "1" } },
            profiles: [
              {
                id: "deepseek",
                name: "DeepSeek",
                models: [
                  {
                    provider: "openai-compatible",
                    modelId: "deepseek-chat",
                    baseURL: "https://example.com/v1",
                  },
                ],
              },
            ],
          },
          null,
          2,
        ),
        "utf8",
      );

      // Partial update to tui.json updates only TUI settings
      saveTuiSettings({ messageWidth: 108, scrollLines: 6 }, tuiPath);

      const loaded = loadTuiSettings(tuiPath);
      expect(loaded.presetId).toBe("9p-standard");
      expect(loaded.mode).toBe("human");

      // Supports persisting god_human ("上帝下凡") and god modes, plus legacy "spectator" alias
      saveTuiSettings({ mode: "god_human" }, tuiPath);
      expect(loadTuiSettings(tuiPath).mode).toBe("god_human");
      saveTuiSettings({ mode: "god" }, tuiPath);
      expect(loadTuiSettings(tuiPath).mode).toBe("god");
      writeFileSync(tuiPath, JSON.stringify({ mode: "spectator" }), "utf8");
      expect(loadTuiSettings(tuiPath).mode).toBe("god");
      saveTuiSettings(
        {
          presetId: "9p-standard",
          mode: "human",
          humanSeat: 8,
          profileId: "custom:deepseek",
          theme: "tokyo-night",
          dayNightTheme: "subtle",
          saveReplay: false,
          messageWidth: 108,
          messageAlign: "center",
          scrollLines: 6,
          sidebarPosition: "right",
          sidebarWidth: 42,
          sidebarSplitPercent: 35,
          chatInputHeight: 5,
          feedHeight: 24,
        },
        tuiPath,
      );
      expect(loaded.humanSeat).toBe(8);
      expect(loaded.profileId).toBe("custom:deepseek");
      expect(loaded.theme).toBe("tokyo-night");
      expect(loaded.dayNightTheme).toBe("subtle");
      expect(loaded.saveReplay).toBe(false);
      expect(loaded.messageWidth).toBe(108);
      expect(loaded.messageAlign).toBe("center");
      expect(loaded.scrollLines).toBe(6);
      expect(loaded.sidebarPosition).toBe("right");
      expect(loaded.sidebarWidth).toBe(42);
      expect(loaded.sidebarSplitPercent).toBe(35);
      expect(loaded.chatInputHeight).toBe(5);
      expect(loaded.feedHeight).toBe(24);

      // tui.json contains only TUI settings (no defaults/profiles)
      const rawTui = JSON.parse(readFileSync(tuiPath, "utf8")) as Record<string, unknown>;
      expect(rawTui.defaults).toBeUndefined();
      expect(rawTui.profiles).toBeUndefined();

      // discoverLineupProfiles reads custom profiles from profiles.json
      const profiles = discoverLineupProfiles(profilesPath);
      expect(profiles.some((p) => p.id === "custom:deepseek")).toBe(true);

      // Out-of-range values are clamped on load
      writeFileSync(
        tuiPath,
        JSON.stringify({
          presetId: "6p-standard",
          humanSeat: 99,
          messageWidth: 10,
          messageAlign: "invalid",
          scrollLines: 999,
          sidebarPosition: "top",
          sidebarWidth: 5,
          sidebarSplitPercent: 5,
          chatInputHeight: 0,
          feedHeight: 2,
        }),
        "utf8",
      );
      const clampedLow = loadTuiSettings(tuiPath);
      expect(clampedLow.humanSeat).toBe(6);
      expect(clampedLow.messageWidth).toBe(MIN_MESSAGE_WIDTH);
      expect(clampedLow.messageAlign).toBe("left");
      expect(clampedLow.scrollLines).toBe(MAX_SCROLL_LINES);
      expect(clampedLow.sidebarPosition).toBe("left");
      expect(clampedLow.sidebarWidth).toBe(MIN_SIDEBAR_WIDTH);
      expect(clampedLow.sidebarSplitPercent).toBe(MIN_SIDEBAR_SPLIT_PERCENT);
      expect(clampedLow.chatInputHeight).toBe(MIN_CHAT_INPUT_HEIGHT);
      expect(clampedLow.feedHeight).toBe(MIN_FEED_HEIGHT);

      writeFileSync(
        tuiPath,
        JSON.stringify({
          messageWidth: 999,
          messageAlign: "right",
          scrollLines: 0,
          sidebarPosition: "right",
          sidebarWidth: 999,
          sidebarSplitPercent: 999,
          chatInputHeight: 999,
          feedHeight: 999,
        }),
        "utf8",
      );
      const clampedHigh = loadTuiSettings(tuiPath);
      expect(clampedHigh.messageWidth).toBe(MAX_MESSAGE_WIDTH);
      expect(clampedHigh.messageAlign).toBe("right");
      expect(clampedHigh.scrollLines).toBe(MIN_SCROLL_LINES);
      expect(clampedHigh.sidebarPosition).toBe("right");
      expect(clampedHigh.sidebarWidth).toBe(MAX_SIDEBAR_WIDTH);
      expect(clampedHigh.sidebarSplitPercent).toBe(MAX_SIDEBAR_SPLIT_PERCENT);
      expect(clampedHigh.chatInputHeight).toBe(MAX_CHAT_INPUT_HEIGHT);
      expect(clampedHigh.feedHeight).toBe(MAX_FEED_HEIGHT);
    } finally {
      if (prevEnvTheme !== undefined) {
        process.env.LUPUS_THEME = prevEnvTheme;
      }
      if (prevEnvDayNight !== undefined) {
        process.env.LUPUS_DAY_NIGHT_THEME = prevEnvDayNight;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("createFixedScrollAccel returns configured scroll lines per notch", () => {
    const accel = createFixedScrollAccel(4);
    expect(accel.tick()).toBe(4);
    expect(accel.tick()).toBe(4);
    accel.reset();
    expect(accel.tick()).toBe(4);

    const minAccel = createFixedScrollAccel(0);
    expect(minAccel.tick()).toBe(1);
  });

  test("tracks live connection warnings, clears them on seat recovery, and keeps transient AI_CALL_ERROR out of default feed", () => {
    let list = appendConnectionWarning([], {
      seat: 4,
      model: "openai-compatible/deepseek",
      attempt: 1,
      maxAttempts: 3,
      maxRetries: 2,
      willRetry: true,
      error: "HTTP 503 Service Unavailable",
      timestamp: "2026-01-01T12:34:56.000Z",
    });
    list = appendConnectionWarning(list, {
      seat: 6,
      model: "openai-compatible/deepseek",
      attempt: 1,
      maxAttempts: 3,
      maxRetries: 2,
      willRetry: true,
      error: "ECONNRESET",
      timestamp: "2026-01-01T12:34:57.000Z",
    });
    expect(list.length).toBe(2);

    // Seat 4 recovers -> only seat 6 warning remains
    list = clearConnectionWarningsForSeat(list, 4);
    expect(list.length).toBe(1);
    expect(list[0]?.seat).toBe(6);

    // Seat 6 recovers -> no warnings displayed
    list = clearConnectionWarningsForSeat(list, 6);
    expect(list.length).toBe(0);

    // Transient AI_CALL_ERROR audit (level: warn) is categorized as "detail" (hidden by default once recovered)
    const transientAudit = formatEvent({
      seq: 10,
      day: 1,
      phase: "Night_WolfChat",
      timestamp: "2026-01-01T12:34:56.000Z",
      visibility: { scope: "god" },
      type: "audit_log",
      seat: 4,
      level: "warn",
      code: "AI_CALL_ERROR",
      message: "4号第 1/3 次模型调用异常：HTTP 503",
    });
    expect(transientAudit?.category).toBe("detail");
    expect(transientAudit?.tag).toBe("警告");

    // Exhausted AI_CONNECTION_EXHAUSTED audit (level: error) is categorized as "error" (always visible)
    const exhaustedAudit = formatEvent({
      seq: 11,
      day: 1,
      phase: "Night_WolfChat",
      timestamp: "2026-01-01T12:34:59.000Z",
      visibility: { scope: "god" },
      type: "audit_log",
      seat: 4,
      level: "error",
      code: "AI_CONNECTION_EXHAUSTED",
      message: "4号连接连续失败，已超出最大重试次数",
    });
    expect(exhaustedAudit?.category).toBe("error");
    expect(exhaustedAudit?.tag).toBe("错误");
  });

  test("formats elapsed seconds and perspective-safe running activity summaries", () => {
    expect(formatElapsedSeconds(-500)).toBe("0s");
    expect(formatElapsedSeconds(0)).toBe("0s");
    expect(formatElapsedSeconds(4900)).toBe("4s");
    expect(formatElapsedSeconds(65_000)).toBe("1m05s");

    const godSeats = [
      { seat: 1, name: "Bot-1", kind: "ai" as const, alive: true, role: "seer" as const, camp: "villagers" as const },
      { seat: 2, name: "Bot-2", kind: "ai" as const, alive: true, role: "werewolf" as const, camp: "werewolves" as const },
    ];

    // God perspective reveals acting seat, role, and night tool
    const godNight = formatRunningActivity({
      pendingStep: {
        mode: "sequential",
        phase: "Night_Seer",
        day: 1,
        actions: [{ seat: 1, tool: "seer_check", promptHint: "" }],
      },
      displayPhase: "Night_Seer",
      useGodPerspective: true,
      seats: godSeats,
    });
    expect(godNight.badge).toBe("1号思考中");
    expect(godNight.detail).toContain("1号（预言家）");
    expect(godNight.detail).toContain("预言家查验");
    expect(godNight.visibleSeats).toEqual([1]);

    // God perspective concurrent votes
    const godVote = formatRunningActivity({
      pendingStep: {
        mode: "concurrent",
        phase: "Day_Vote",
        day: 1,
        actions: [
          { seat: 1, tool: "cast_vote", promptHint: "" },
          { seat: 2, tool: "cast_vote", promptHint: "" },
        ],
      },
      displayPhase: "Day_Vote",
      useGodPerspective: true,
      seats: godSeats,
    });
    expect(godVote.badge).toBe("投票放逐中(2)");
    expect(godVote.detail).toContain("1号、2号");
    expect(godVote.visibleSeats).toEqual([1, 2]);

    // Player perspective during Night must NOT leak acting seat or night role
    const playerNight = formatRunningActivity({
      pendingStep: {
        mode: "sequential",
        phase: "Night_Seer",
        day: 1,
        actions: [{ seat: 1, tool: "seer_check", promptHint: "" }],
      },
      displayPhase: "Night",
      useGodPerspective: false,
      seats: godSeats.map(({ seat, name, kind, alive }) => ({ seat, name, kind, alive })),
    });
    expect(playerNight.badge).toBe("夜晚行动中");
    expect(playerNight.detail).not.toContain("1号");
    expect(playerNight.detail).not.toContain("预言家");
    expect(playerNight.visibleSeats).toEqual([]);

    // Player perspective during Day_Discuss safely names the speaking seat
    const playerDay = formatRunningActivity({
      pendingStep: {
        mode: "sequential",
        phase: "Day_Discuss",
        day: 1,
        actions: [{ seat: 2, tool: "day_speak", promptHint: "" }],
      },
      displayPhase: "Day_Discuss",
      useGodPerspective: false,
      seats: godSeats.map(({ seat, name, kind, alive }) => ({ seat, name, kind, alive })),
    });
    expect(playerDay.badge).toBe("2号思考中");
    expect(playerDay.detail).toContain("2号");
    expect(playerDay.visibleSeats).toEqual([2]);
  });
});
