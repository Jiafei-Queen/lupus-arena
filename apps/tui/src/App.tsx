import type { TerminalColors } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_TUI_SETTINGS,
  discoverLineupProfiles,
  loadTuiSettings,
  saveTuiSettings,
  type GameLaunchConfig,
  type TuiSettings,
} from "./config.ts";
import { GameScreen } from "./components/GameScreen.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { ReplayScreen } from "./components/ReplayScreen.tsx";
import { ThemeProvider, type DayNightThemeMode, type ThemeId } from "./theme.ts";

export interface AppProps {
  initialReplayPath?: string;
  autoStartDemo?: boolean;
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

export function App({ initialReplayPath, autoStartDemo }: AppProps) {
  const renderer = useRenderer();
  const profiles = useMemo(() => discoverLineupProfiles(), []);
  const [settings, setSettings] = useState<TuiSettings>(() => loadTuiSettings());
  const [systemPalette, setSystemPalette] = useState<TerminalColors | null>(null);

  const updateSettings = useCallback((patch: Partial<TuiSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveTuiSettings(next);
      return next;
    });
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

  const [screen, setScreen] = useState<Screen>(() => {
    if (initialReplayPath) {
      return { kind: "replay", filePath: initialReplayPath };
    }
    if (autoStartDemo) {
      return { kind: "game", config: DEMO_LAUNCH_CONFIG };
    }
    return { kind: "lobby" };
  });

  const handleQuit = () => {
    renderer.destroy();
    process.exit(0);
  };

  let content = (
    <Lobby
      profiles={profiles}
      settings={settings}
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
