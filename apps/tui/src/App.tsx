import type { TerminalColors } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  areTuiSettingsEqual,
  DEFAULT_TUI_SETTINGS,
  discoverLineupProfiles,
  discoverLineupProfilesResult,
  getTuiConfigPath,
  loadTuiSettings,
  saveTuiSettings,
  type GameLaunchConfig,
  type LineupProfile,
  type TuiSettings,
} from "./config.ts";
import {
  createConfigHotReloader,
  type ConfigHotReloader,
  type ConfigNotice,
} from "./config-watcher.ts";
import { GameScreen } from "./components/GameScreen.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { ReplayScreen } from "./components/ReplayScreen.tsx";
import { ThemeProvider, type DayNightThemeMode, type ThemeId } from "./theme.ts";

export interface AppConfigOptions {
  tuiConfigPath?: string;
  profilesConfigPath?: string;
  localProfilesConfigPath?: string;
  envConfigPath?: string;
  env?: NodeJS.ProcessEnv;
  debounceMs?: number;
  fallbackPollMs?: number;
  noticeDurationMs?: number;
}

export interface AppProps {
  initialReplayPath?: string;
  autoStartDemo?: boolean;
  configOptions?: AppConfigOptions;
}

type Screen =
  | { kind: "lobby" }
  | { kind: "game"; config: GameLaunchConfig }
  | { kind: "replay"; filePath: string };

const DEMO_LAUNCH_CONFIG: GameLaunchConfig = {
  presetId: DEFAULT_TUI_SETTINGS.presetId,
  mode: DEFAULT_TUI_SETTINGS.mode,
  humanSeat: DEFAULT_TUI_SETTINGS.humanSeat,
  humanName: DEFAULT_TUI_SETTINGS.humanName,
  profileId: "demo",
  saveReplay: DEFAULT_TUI_SETTINGS.saveReplay,
};

export function App({ initialReplayPath, autoStartDemo, configOptions }: AppProps) {
  const renderer = useRenderer();
  const env = configOptions?.env;
  const tuiConfigPath =
    configOptions?.tuiConfigPath ?? getTuiConfigPath(process.platform, env);
  const profilesConfigPath = configOptions?.profilesConfigPath;
  const localProfilesConfigPath = configOptions?.localProfilesConfigPath;
  const envConfigPath = configOptions?.envConfigPath;
  const debounceMs = configOptions?.debounceMs;
  const fallbackPollMs = configOptions?.fallbackPollMs;
  const noticeDurationMs = configOptions?.noticeDurationMs ?? 4000;

  const [profiles, setProfiles] = useState<LineupProfile[]>(() => {
    const res = discoverLineupProfilesResult({
      profilesPath: profilesConfigPath,
      localProfilesPath: localProfilesConfigPath,
      env,
    });
    return res.ok ? res.profiles : discoverLineupProfiles(profilesConfigPath, env);
  });
  const [settings, setSettings] = useState<TuiSettings>(() =>
    loadTuiSettings(tuiConfigPath, env),
  );
  const [configNotice, setConfigNotice] = useState<ConfigNotice | null>(null);
  const [systemPalette, setSystemPalette] = useState<TerminalColors | null>(null);

  const reloaderRef = useRef<ConfigHotReloader | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [screen, setScreen] = useState<Screen>(() => {
    if (initialReplayPath) {
      return { kind: "replay", filePath: initialReplayPath };
    }
    if (autoStartDemo) {
      return {
        kind: "game",
        config: {
          ...DEMO_LAUNCH_CONFIG,
          saveReplay: settings.saveReplay,
        },
      };
    }
    return { kind: "lobby" };
  });

  const screenRef = useRef<Screen>(screen);
  screenRef.current = screen;

  const showConfigNotice = useCallback(
    (notice: ConfigNotice) => {
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setConfigNotice(notice);
      if (notice.level === "info" && noticeDurationMs > 0) {
        const timer = setTimeout(() => {
          noticeTimerRef.current = null;
          setConfigNotice(null);
        }, noticeDurationMs);
        timer.unref?.();
        noticeTimerRef.current = timer;
      }
    },
    [noticeDurationMs],
  );

  const updateSettings = useCallback(
    (patch: Partial<TuiSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        const written = saveTuiSettings(next, tuiConfigPath);
        if (written !== null) {
          reloaderRef.current?.notifyInternalWrite(tuiConfigPath, written);
        }
        return next;
      });
    },
    [tuiConfigPath],
  );

  const handleReloadConfig = useCallback(() => {
    reloaderRef.current?.reloadNow();
  }, []);

  const handleChangeTheme = useCallback(
    (nextTheme: ThemeId) => {
      updateSettings({ theme: nextTheme });
    },
    [updateSettings],
  );

  const handleChangeDayNightMode = useCallback(
    (nextMode: DayNightThemeMode) => {
      updateSettings({ dayNightTheme: nextMode });
    },
    [updateSettings],
  );

  useEffect(() => {
    const reloader = createConfigHotReloader({
      tuiConfigPath,
      profilesConfigPath,
      localProfilesConfigPath,
      envConfigPath,
      env,
      debounceMs,
      fallbackPollMs,
      onReload: (event) => {
        if (event.settings) {
          const nextSettings = event.settings;
          setSettings((prev) =>
            areTuiSettingsEqual(prev, nextSettings) ? prev : nextSettings,
          );
        }
        if (event.profiles) {
          setProfiles(event.profiles);
        }

        if (event.error) {
          showConfigNotice({
            level: "error",
            shortLabel: `配置错误 (${event.fileName})`,
            message: `配置重载失败 (${event.fileName})：${event.error}（已保留当前生效配置）`,
          });
          return;
        }

        const inGame = screenRef.current.kind === "game";
        if (event.manual) {
          showConfigNotice({
            level: "info",
            shortLabel: "已重载配置",
            message: inGame
              ? "已手动重载配置文件（界面立即生效，AI 模型参数下回合生效）"
              : "已手动重载配置文件",
          });
          return;
        }

        if (event.kind === "profiles") {
          showConfigNotice({
            level: "info",
            shortLabel: inGame
              ? `已重载 ${event.fileName} · 下回合生效`
              : `已重载 ${event.fileName}`,
            message: inGame
              ? `已热重载 ${event.fileName}，AI 模型参数将在下回合生效`
              : `已热重载 ${event.fileName}`,
          });
          return;
        }

        if (event.kind === "env") {
          showConfigNotice({
            level: "info",
            shortLabel: `已重载 ${event.fileName}`,
            message: inGame
              ? `已热重载 ${event.fileName}（界面立即生效，模型参数下回合生效）`
              : `已热重载 ${event.fileName}`,
          });
          return;
        }

        showConfigNotice({
          level: "info",
          shortLabel: `已重载 ${event.fileName}`,
          message: `已热重载 ${event.fileName}`,
        });
      },
    });
    reloaderRef.current = reloader;

    return () => {
      reloader.close();
      reloaderRef.current = null;
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    };
  }, [
    tuiConfigPath,
    profilesConfigPath,
    localProfilesConfigPath,
    envConfigPath,
    env,
    debounceMs,
    fallbackPollMs,
    showConfigNotice,
  ]);

  useEffect(() => {
    let active = true;
    renderer
      .getPalette({ timeout: 300 })
      .then((pal) => {
        if (active) setSystemPalette(pal);
      })
      .catch(() => {
        // Terminal does not support OSC palette queries; fallback palette applies
      });
    return () => {
      active = false;
    };
  }, [renderer]);

  const handleQuit = () => {
    reloaderRef.current?.close();
    renderer.destroy();
    process.exit(0);
  };

  let content = (
    <Lobby
      profiles={profiles}
      settings={settings}
      configNotice={configNotice}
      onReloadConfig={handleReloadConfig}
      onUpdateSettings={updateSettings}
      onStartGame={(cfg) => {
        updateSettings({
          presetId: cfg.presetId,
          mode: cfg.mode,
          humanSeat: cfg.humanSeat,
          humanName: cfg.humanName,
          profileId: cfg.profileId,
          saveReplay: cfg.saveReplay,
        });
        setScreen({ kind: "game", config: cfg });
      }}
      onOpenReplay={(filePath) => setScreen({ kind: "replay", filePath })}
      onQuit={handleQuit}
    />
  );

  if (screen.kind === "game") {
    const profile =
      profiles.find((p) => p.id === screen.config.profileId) ?? profiles[0]!;
    content = (
      <GameScreen
        config={screen.config}
        profile={profile}
        configNotice={configNotice}
        onReloadConfig={handleReloadConfig}
        messageWidth={settings.messageWidth}
        messageAlign={settings.messageAlign}
        scrollLines={settings.scrollLines}
        sidebarPosition={settings.sidebarPosition}
        sidebarWidth={settings.sidebarWidth}
        sidebarSplitPercent={settings.sidebarSplitPercent}
        chatInputHeight={settings.chatInputHeight}
        feedHeight={settings.feedHeight}
        onUpdateSettings={updateSettings}
        onExitToLobby={() => setScreen({ kind: "lobby" })}
      />
    );
  } else if (screen.kind === "replay") {
    content = (
      <ReplayScreen
        filePath={screen.filePath}
        configNotice={configNotice}
        onReloadConfig={handleReloadConfig}
        messageWidth={settings.messageWidth}
        messageAlign={settings.messageAlign}
        scrollLines={settings.scrollLines}
        sidebarPosition={settings.sidebarPosition}
        sidebarWidth={settings.sidebarWidth}
        sidebarSplitPercent={settings.sidebarSplitPercent}
        feedHeight={settings.feedHeight}
        onUpdateSettings={updateSettings}
        onExitToLobby={() => setScreen({ kind: "lobby" })}
      />
    );
  }

  return (
    <ThemeProvider
      themeId={settings.theme}
      onChangeTheme={handleChangeTheme}
      dayNightMode={settings.dayNightTheme}
      onChangeDayNightMode={handleChangeDayNightMode}
      systemPalette={systemPalette}
    >
      {content}
    </ThemeProvider>
  );
}
