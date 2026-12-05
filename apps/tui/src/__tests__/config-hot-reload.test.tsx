import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { App } from "../App.tsx";
import {
  DEFAULT_TUI_SETTINGS,
  loadTuiSettings,
  parseDotEnv,
  saveTuiSettings,
} from "../config.ts";
import {
  createConfigHotReloader,
  type ConfigReloadEvent,
} from "../config-watcher.ts";

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2500,
  intervalMs = 20,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await Bun.sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe("@lupus/tui config hot reload", () => {
  test("parseDotEnv parses standard entries, quotes, exports, comments, and JSON values", () => {
    const parsed = parseDotEnv(`
      # comment line
      OPENAI_API_KEY=sk-test-123
      export LUPUS_THEME="tokyo-night"
      LUPUS_TEMP=0.6 # inline comment
      LUPUS_HEADERS={"X-Session-Id":"{{CTX_ID}}"}
      QUOTED_MULTI="line1\\nline2"
      SINGLE_LITERAL='keep # hash'
    `);
    expect(parsed.OPENAI_API_KEY).toBe("sk-test-123");
    expect(parsed.LUPUS_THEME).toBe("tokyo-night");
    expect(parsed.LUPUS_TEMP).toBe("0.6");
    expect(parsed.LUPUS_HEADERS).toBe('{"X-Session-Id":"{{CTX_ID}}"}');
    expect(parsed.QUOTED_MULTI).toBe("line1\nline2");
    expect(parsed.SINGLE_LITERAL).toBe("keep # hash");
  });

  test("hot-reloads tui.json on external edit & atomic rename, suppresses self-writes, and recovers from invalid JSON", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lupus-hot-tui-"));
    const tuiPath = join(dir, "tui.json");
    const profilesPath = join(dir, "profiles.json");
    const localProfilesPath = join(dir, "lupus.profiles.json");
    const envPath = join(dir, ".env");
    const env: NodeJS.ProcessEnv = {};

    const initialJson = `${JSON.stringify({ theme: "lupus", messageWidth: 76 }, null, 2)}\n`;
    writeFileSync(tuiPath, initialJson, "utf8");

    const events: ConfigReloadEvent[] = [];
    const reloader = createConfigHotReloader({
      tuiConfigPath: tuiPath,
      profilesConfigPath: profilesPath,
      localProfilesConfigPath: localProfilesPath,
      envConfigPath: envPath,
      env,
      debounceMs: 30,
      onReload: (ev) => events.push(ev),
    });

    try {
      // 1. Self-write is suppressed and produces no reload event
      const written = saveTuiSettings({ messageWidth: 88 }, tuiPath);
      expect(written).not.toBeNull();
      reloader.notifyInternalWrite(tuiPath, written!);
      await Bun.sleep(100);
      expect(events.length).toBe(0);

      // 2. External edit via atomic temp-file + rename triggers hot reload
      const tmpFile = join(dir, "tui.json.tmp");
      const externalJson = `${JSON.stringify(
        {
          theme: "tokyo-night",
          dayNightTheme: "subtle",
          messageWidth: 104,
          messageAlign: "center",
          sidebarPosition: "right",
        },
        null,
        2,
      )}\n`;
      writeFileSync(tmpFile, externalJson, "utf8");
      renameSync(tmpFile, tuiPath);

      await waitFor(() => events.length >= 1);
      expect(events[0]?.kind).toBe("tui");
      expect(events[0]?.error).toBeUndefined();
      expect(events[0]?.settings?.theme).toBe("tokyo-night");
      expect(events[0]?.settings?.dayNightTheme).toBe("subtle");
      expect(events[0]?.settings?.messageWidth).toBe(104);
      expect(events[0]?.settings?.messageAlign).toBe("center");
      expect(events[0]?.settings?.sidebarPosition).toBe("right");

      // 3. Invalid JSON emits non-fatal error without emitting default settings
      writeFileSync(tuiPath, "{ invalid json", "utf8");
      await waitFor(() => events.length >= 2);
      expect(events[1]?.kind).toBe("tui");
      expect(events[1]?.error).toContain("JSON 语法错误");
      expect(events[1]?.settings).toBeUndefined();

      // 4. Reverting back to the exact previous valid JSON still emits recovery event
      writeFileSync(tuiPath, externalJson, "utf8");
      await waitFor(() => events.length >= 3);
      expect(events[2]?.kind).toBe("tui");
      expect(events[2]?.error).toBeUndefined();
      expect(events[2]?.settings?.theme).toBe("tokyo-night");
      expect(events[2]?.settings?.messageWidth).toBe(104);
    } finally {
      reloader.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("hot-reloads profiles.json, local lupus.profiles.json override, and fallback on deletion", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lupus-hot-profiles-"));
    const tuiPath = join(dir, "tui.json");
    const profilesPath = join(dir, "profiles.json");
    const localProfilesPath = join(dir, "lupus.profiles.json");
    const envPath = join(dir, ".env");
    const env: NodeJS.ProcessEnv = {};

    writeFileSync(
      profilesPath,
      JSON.stringify({
        profiles: [
          {
            id: "global-team",
            name: "全局阵容",
            models: [{ provider: "openai", modelId: "gpt-4.1-mini" }],
          },
        ],
      }),
      "utf8",
    );

    const events: ConfigReloadEvent[] = [];
    const reloader = createConfigHotReloader({
      tuiConfigPath: tuiPath,
      profilesConfigPath: profilesPath,
      localProfilesConfigPath: localProfilesPath,
      envConfigPath: envPath,
      env,
      debounceMs: 30,
      onReload: (ev) => events.push(ev),
    });

    try {
      // 1. Modify profiles.json
      writeFileSync(
        profilesPath,
        JSON.stringify({
          profiles: [
            {
              id: "global-team",
              name: "全局阵容 V2",
              models: [
                {
                  provider: "openai",
                  modelId: "gpt-4.1",
                  temperature: 0.4,
                },
              ],
            },
          ],
        }),
        "utf8",
      );

      await waitFor(() => events.length >= 1);
      expect(events[0]?.kind).toBe("profiles");
      const updated = events[0]?.profiles?.find((p) => p.id === "custom:global-team");
      expect(updated?.name).toContain("全局阵容 V2");
      expect(updated?.models?.[0]?.modelConfig.modelId).toBe("gpt-4.1");
      expect(updated?.models?.[0]?.modelConfig.temperature).toBe(0.4);

      // 2. Create local lupus.profiles.json -> overrides profiles.json
      writeFileSync(
        localProfilesPath,
        JSON.stringify({
          profiles: [
            {
              id: "local-override",
              name: "本地覆盖阵容",
              models: [{ provider: "anthropic", modelId: "claude-sonnet-4-20250514" }],
            },
          ],
        }),
        "utf8",
      );

      await waitFor(() => events.length >= 2);
      expect(events[1]?.fileName).toBe("lupus.profiles.json");
      expect(
        events[1]?.profiles?.some((p) => p.id === "custom:local-override"),
      ).toBe(true);
      expect(
        events[1]?.profiles?.some((p) => p.id === "custom:global-team"),
      ).toBe(false);

      // 3. Delete local lupus.profiles.json -> falls back to profiles.json
      unlinkSync(localProfilesPath);
      await waitFor(() => events.length >= 3);
      expect(events[2]?.fileName).toBe("profiles.json");
      expect(
        events[2]?.profiles?.some((p) => p.id === "custom:global-team"),
      ).toBe(true);
    } finally {
      reloader.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("hot-reloads .env additions and removals while preserving shell baseline variables", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lupus-hot-env-"));
    const tuiPath = join(dir, "tui.json");
    const profilesPath = join(dir, "profiles.json");
    const localProfilesPath = join(dir, "lupus.profiles.json");
    const envPath = join(dir, ".env");
    const env: NodeJS.ProcessEnv = { SHELL_ONLY: "keep-me" };

    const events: ConfigReloadEvent[] = [];
    const reloader = createConfigHotReloader({
      tuiConfigPath: tuiPath,
      profilesConfigPath: profilesPath,
      localProfilesConfigPath: localProfilesPath,
      envConfigPath: envPath,
      env,
      debounceMs: 30,
      onReload: (ev) => events.push(ev),
    });

    try {
      writeFileSync(
        envPath,
        "LUPUS_THEME=rose-pine\nOPENAI_API_KEY=sk-live-test\nLUPUS_TEMP=0.35\n",
        "utf8",
      );
      await waitFor(() => events.length >= 1);
      expect(events[0]?.kind).toBe("env");
      expect(events[0]?.settings?.theme).toBe("rose-pine");
      const openaiProfile = events[0]?.profiles?.find((p) => p.id === "openai");
      expect(openaiProfile).toBeDefined();
      expect(openaiProfile?.models?.[0]?.modelConfig.temperature).toBe(0.35);

      // Remove OPENAI_API_KEY and LUPUS_THEME from .env
      writeFileSync(envPath, "LUPUS_TEMP=0.8\n", "utf8");
      await waitFor(() => events.length >= 2);
      expect(env.OPENAI_API_KEY).toBeUndefined();
      expect(env.LUPUS_THEME).toBeUndefined();
      expect(env.SHELL_ONLY).toBe("keep-me");
      expect(events[1]?.settings?.theme).toBe(DEFAULT_TUI_SETTINGS.theme);
      expect(events[1]?.profiles?.some((p) => p.id === "openai")).toBe(false);
    } finally {
      reloader.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("handles initially missing config directory and triggers hot reload once created", async () => {
    const baseDir = mkdtempSync(join(tmpdir(), "lupus-hot-missing-dir-"));
    const missingConfigDir = join(baseDir, "future-config");
    const tuiPath = join(missingConfigDir, "tui.json");
    const profilesPath = join(missingConfigDir, "profiles.json");
    const localProfilesPath = join(baseDir, "lupus.profiles.json");
    const envPath = join(baseDir, ".env");
    const env: NodeJS.ProcessEnv = {};

    const events: ConfigReloadEvent[] = [];
    const reloader = createConfigHotReloader({
      tuiConfigPath: tuiPath,
      profilesConfigPath: profilesPath,
      localProfilesConfigPath: localProfilesPath,
      envConfigPath: envPath,
      env,
      debounceMs: 20,
      fallbackPollMs: 40,
      onReload: (ev) => events.push(ev),
    });

    try {
      mkdirSync(missingConfigDir, { recursive: true });
      writeFileSync(tuiPath, JSON.stringify({ theme: "gruvbox-dark" }), "utf8");

      await waitFor(() => events.length >= 1);
      expect(events[0]?.kind).toBe("tui");
      expect(events[0]?.settings?.theme).toBe("gruvbox-dark");
    } finally {
      reloader.close();
      rmSync(baseDir, { recursive: true, force: true });
    }
  });

  test("App UI live-updates Lobby on tui.json/profiles.json edits, shows error banner on invalid JSON, and supports manual r reload", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lupus-app-hot-"));
    const tuiPath = join(dir, "tui.json");
    const profilesPath = join(dir, "profiles.json");
    const localProfilesPath = join(dir, "lupus.profiles.json");
    const envPath = join(dir, ".env");
    const env: NodeJS.ProcessEnv = {};

    writeFileSync(
      tuiPath,
      JSON.stringify({ presetId: "6p-standard", theme: "lupus" }),
      "utf8",
    );
    writeFileSync(profilesPath, JSON.stringify({ profiles: [] }), "utf8");

    const setup = await testRender(
      <App
        configOptions={{
          tuiConfigPath: tuiPath,
          profilesConfigPath: profilesPath,
          localProfilesConfigPath: localProfilesPath,
          envConfigPath: envPath,
          env,
          debounceMs: 25,
          noticeDurationMs: 10000,
        }}
      />,
      { width: 110, height: 34 },
    );

    try {
      await setup.renderOnce();
      let frame = setup.captureCharFrame();
      expect(frame).toContain("6人标准局");

      // 1. Hot-reload tui.json -> changes preset to 9p-standard & shows notice pill
      await act(async () => {
        writeFileSync(
          tuiPath,
          JSON.stringify({ presetId: "9p-standard", theme: "tokyo-night" }),
          "utf8",
        );
        await waitFor(() => {
          return loadTuiSettings(tuiPath, env).presetId === "9p-standard";
        });
        await Bun.sleep(100);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      expect(frame).toContain("9人标准局");
      expect(frame).toContain("已重载 tui.json");

      // 2. Hot-reload profiles.json -> new AI lineup becomes selectable live in Lobby
      await act(async () => {
        writeFileSync(
          profilesPath,
          JSON.stringify({
            profiles: [
              {
                id: "hot-arena",
                name: "热重载战队",
                models: [{ provider: "openai", modelId: "gpt-4.1-mini" }],
              },
            ],
          }),
          "utf8",
        );
        await Bun.sleep(120);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      expect(frame).toContain("已重载 profiles.json");

      // Select the newly loaded profile via tui.json update to verify it renders in Lobby
      await act(async () => {
        writeFileSync(
          tuiPath,
          JSON.stringify({
            presetId: "9p-standard",
            profileId: "custom:hot-arena",
          }),
          "utf8",
        );
        await Bun.sleep(120);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      expect(frame).toContain("热重载战队 (配置)");

      // 3. Malformed JSON shows error banner while retaining last valid preset (9p-standard)
      await act(async () => {
        writeFileSync(tuiPath, "{ broken", "utf8");
        await Bun.sleep(120);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      expect(frame).toContain("配置热重载失败");
      expect(frame).toContain("9人标准局");

      // 4. Fix tui.json -> error banner disappears
      await act(async () => {
        writeFileSync(
          tuiPath,
          JSON.stringify({
            presetId: "9p-standard",
            profileId: "custom:hot-arena",
          }),
          "utf8",
        );
        await Bun.sleep(120);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      expect(frame).not.toContain("配置热重载失败");

      // 5. Press 'r' -> manual reload confirmation
      await act(async () => {
        setup.mockInput.pressKey("r");
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
      expect(frame).toContain("已重载配置");
    } finally {
      await setup.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("hot-reloading tui.json and profiles.json mid-game updates live UI without restarting the running game", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lupus-ingame-hot-"));
    const tuiPath = join(dir, "tui.json");
    const profilesPath = join(dir, "profiles.json");
    const localProfilesPath = join(dir, "lupus.profiles.json");
    const envPath = join(dir, ".env");
    const env: NodeJS.ProcessEnv = {};

    writeFileSync(
      tuiPath,
      JSON.stringify({
        theme: "lupus",
        sidebarPosition: "left",
        saveReplay: false,
      }),
      "utf8",
    );
    writeFileSync(profilesPath, JSON.stringify({ profiles: [] }), "utf8");

    const setup = await testRender(
      <App
        autoStartDemo
        configOptions={{
          tuiConfigPath: tuiPath,
          profilesConfigPath: profilesPath,
          localProfilesConfigPath: localProfilesPath,
          envConfigPath: envPath,
          env,
          debounceMs: 25,
          noticeDurationMs: 10000,
        }}
      />,
      { width: 120, height: 28 },
    );

    try {
      await setup.renderOnce();
      const beforeLines = setup.captureCharFrame().split("\n");
      const beforeHeader = beforeLines.find(
        (l) => l.includes("座位") && l.includes("上帝视角"),
      );
      expect(beforeHeader).toBeDefined();
      expect(beforeHeader!.indexOf("座位")).toBeLessThan(
        beforeHeader!.indexOf("上帝视角"),
      );

      // Pause game so we can assert game state is NOT reset when profiles.json reloads
      await act(async () => {
        setup.mockInput.pressKey(" ");
      });
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain("已暂停");

      // 1. Hot-reload tui.json mid-game -> moves sidebar to right immediately while keeping paused state
      await act(async () => {
        writeFileSync(
          tuiPath,
          JSON.stringify({
            theme: "tokyo-night",
            sidebarPosition: "right",
            saveReplay: false,
          }),
          "utf8",
        );
        await Bun.sleep(120);
      });
      await setup.renderOnce();
      const afterTuiFrame = setup.captureCharFrame();
      const afterHeader = afterTuiFrame
        .split("\n")
        .find((l) => l.includes("座位") && l.includes("上帝视角"));
      expect(afterHeader).toBeDefined();
      expect(afterHeader!.indexOf("上帝视角")).toBeLessThan(
        afterHeader!.indexOf("座位"),
      );
      expect(afterTuiFrame).toContain("已暂停");
      expect(afterTuiFrame).toContain("已重载 tui.json");

      // 2. Hot-reload profiles.json mid-game -> does NOT restart GameScreen (paused state preserved!)
      await act(async () => {
        writeFileSync(
          profilesPath,
          JSON.stringify({
            profiles: [
              {
                id: "midgame-team",
                name: "局中热更新阵容",
                models: [{ provider: "openai", modelId: "gpt-4.1" }],
              },
            ],
          }),
          "utf8",
        );
        await Bun.sleep(120);
      });
      await setup.renderOnce();
      const afterProfilesFrame = setup.captureCharFrame();
      expect(afterProfilesFrame).toContain("已暂停");
      expect(afterProfilesFrame).toContain("下回合生效");
    } finally {
      await setup.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
