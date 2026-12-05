import { useRenderer } from "@opentui/react";
import { useMemo, useState } from "react";
import {
  discoverLineupProfiles,
  type GameLaunchConfig,
} from "./config.ts";
import { GameScreen } from "./components/GameScreen.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { ReplayScreen } from "./components/ReplayScreen.tsx";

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

  if (screen.kind === "game") {
    const profile =
      profiles.find((p) => p.id === screen.config.profileId) ?? profiles[0]!;
    return (
      <GameScreen
        config={screen.config}
        profile={profile}
        onExitToLobby={() => setScreen({ kind: "lobby" })}
      />
    );
  }

  if (screen.kind === "replay") {
    return (
      <ReplayScreen
        filePath={screen.filePath}
        onExitToLobby={() => setScreen({ kind: "lobby" })}
      />
    );
  }

  return (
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
}
