import type { TerminalColors } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useEffect, useMemo, useState } from "react";
import {
  discoverDefaultThemeName,
  discoverLineupProfiles,
  type GameLaunchConfig,
} from "./config.ts";
import { GameScreen } from "./components/GameScreen.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { ReplayScreen } from "./components/ReplayScreen.tsx";
import { resolveThemeId, ThemeProvider, type ThemeId } from "./theme.ts";

export interface AppProps {
  initialReplayPath?: string;
  autoStartDemo?: boolean;
}

type Screen =
  | { kind: "lobby" }
  | { kind: "game"; config: GameLaunchConfig }
  | { kind: "replay"; filePath: string };

const DEFAULT_CONFIG: GameLaunchConfig = {
  presetId: "6p-standard",
  mode: "spectator",
  humanSeat: 1,
  humanName: "玩家",
  profileId: "demo",
  saveReplay: true,
};

export function App({ initialReplayPath, autoStartDemo }: AppProps) {
  const renderer = useRenderer();
  const profiles = useMemo(() => discoverLineupProfiles(), []);
  const [lastConfig, setLastConfig] = useState<GameLaunchConfig>(DEFAULT_CONFIG);
  const [themeId, setThemeId] = useState<ThemeId>(() =>
    resolveThemeId(discoverDefaultThemeName()),
  );
  const [systemPalette, setSystemPalette] = useState<TerminalColors | null>(null);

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
      return { kind: "game", config: DEFAULT_CONFIG };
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
      initialConfig={lastConfig}
      onStartGame={(cfg) => {
        setLastConfig(cfg);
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
        onExitToLobby={() => setScreen({ kind: "lobby" })}
      />
    );
  } else if (screen.kind === "replay") {
    content = (
      <ReplayScreen
        filePath={screen.filePath}
        onExitToLobby={() => setScreen({ kind: "lobby" })}
      />
    );
  }

  return (
    <ThemeProvider
      themeId={themeId}
      onChangeTheme={setThemeId}
      systemPalette={systemPalette}
    >
      {content}
    </ThemeProvider>
  );
}
