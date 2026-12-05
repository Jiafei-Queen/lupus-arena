import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { PRESETS } from "@lupus/core";

function App() {
  const presetList = Object.values(PRESETS)
    .map((p) => `${p.id} (${p.name})`)
    .join("  |  ");

  return (
    <box flexDirection="column" padding={1} gap={1}>
      <text>LUPUS - TUI-First AI Werewolf Arena</text>
      <text>{`Presets: ${presetList}`}</text>
      <text>Press Ctrl+C to exit.</text>
    </box>
  );
}

const renderer = await createCliRenderer({ exitOnCtrlC: true });
createRoot(renderer).render(<App />);
