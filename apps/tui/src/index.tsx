#!/usr/bin/env bun
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import pkg from "../package.json" with { type: "json" };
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
  } else if (arg === "--version" || arg === "-v") {
    console.log(`lupus ${pkg.version}`);
    process.exit(0);
  } else if (arg === "--help" || arg === "-h") {
    console.log(`
Lupus v${pkg.version} - TUI-First AI Werewolf Arena

Usage:
  lupus                         Open interactive lobby
  lupus --demo                  Start 6p Demo Bot spectator game immediately
  lupus --replay <file>         Open a saved .jsonl replay file
  lupus --version               Show version
  lupus --help                  Show this help message

Development:
  bun run tui [-- --demo | --replay <file>]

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
