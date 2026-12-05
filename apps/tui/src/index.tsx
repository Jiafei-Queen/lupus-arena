#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { App } from "./App.tsx";

const args = process.argv.slice(2);
let initialReplayPath: string | undefined;
let autoStartDemo = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--replay" && args[i + 1]) {
    initialReplayPath = args[i + 1];
    i++;
  } else if (arg === "--demo") {
    autoStartDemo = true;
  } else if (arg === "--help" || arg === "-h") {
    console.log(`
Lupus - TUI-First AI Werewolf Arena

Usage:
  bun run tui                   Open interactive lobby
  bun run tui -- --demo         Start 6p Demo Bot spectator game immediately
  bun run tui -- --replay <file> Open a saved .jsonl replay file

Environment variables (optional, for real LLMs):
  OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY,
  DEEPSEEK_API_KEY, OPENROUTER_API_KEY, or LUPUS_BASE_URL + LUPUS_MODEL
`);
    process.exit(0);
  }
}

const renderer = await createCliRenderer({
  exitOnCtrlC: true,
  useMouse: true,
  enableMouseMovement: false,
});
createRoot(renderer).render(
  <App initialReplayPath={initialReplayPath} autoStartDemo={autoStartDemo} />,
);
