# AGENTS.md

Lupus is a Bun + TypeScript monorepo for a TUI-first AI Werewolf engine. The working product is `apps/tui` plus `packages/*`. `apps/web` is a one-line stub and `apps/desktop` is README-only, despite what the README/docs promise. Treat `docs/` as design intent and verify features against `package.json` scripts and source.

## Commands

```bash
bun install
bun run typecheck        # every workspace via bun --filter
bun test                 # all tests (no API keys needed)
bun test packages/core/src/__tests__/engine.test.ts
bun test -t "deterministic"  # filter by test name
bun run tui              # interactive lobby
bun run tui -- --demo    # instant 6p demo game, fully offline
bun run tui -- --replay replays/<gameId>.jsonl
bun run build            # compiled binary at dist/lupus
```

- Use Bun, not npm/pnpm/yarn. There is no linter or formatter configured.
- Tests are `bun:test` files under `src/__tests__/`. TUI tests use `@opentui/react/test-utils` and may print React `act(...)` warnings; that is expected.
- `bun run typecheck` silently skips workspaces without a `typecheck` script (currently `apps/desktop`).

## Architecture boundaries

Dependency direction: `apps/* -> runtime -> core -> protocol`; also `runtime -> ai -> protocol`, and TUI imports core/protocol/runtime directly.

- `@lupus/protocol`: Zod schemas and shared types only. No I/O, LLM SDK, or game logic.
- `@lupus/core`: pure FSM, rules, win checks, view projection. No network, filesystem, timers, LLM, or ambient randomness; randomness comes from the injected seed.
- `@lupus/ai`: prompt building, Vercel AI SDK calls, tool validation/retry. It receives only `PlayerView` and must never mutate state.
- `@lupus/runtime`: `GameRunner`, controller scheduling, event store. Rule checks must go through `core`, not be reimplemented here.
- `GodState` stays inside core. AI and human players get `projectPlayerView(state, seat)`; observers get public or god projections. Keep that isolation when touching prompts, events, or UI.
- The append-only `GameEvent` stream is the source of truth. `GameRunner` persists it through `EventStore`; replay files are JSONL.

## Tool/action conventions

- LLM tool names are lowercase snake_case and match `Action` names 1:1 (`wolf_kill`, `seer_check`, `witch_act`, `cast_vote`, ...). Keep `packages/ai/src/tools.ts` and protocol schemas in sync.
- Decisions separate `thought` (private), `speech` (public/wolf chat), and `action` (validated tool call).
- Illegal actions are rejected by core and may be retried by ai; the runtime has a final fallback so games never hang.

## Configuration and runtime data

- `.env` (template in `.env.example`) is read from the process cwd and hot-reloaded. API keys auto-create provider profiles; two or more providers add a "mixed arena" profile.
- Custom model profiles live in `./lupus.profiles.json` (wins) or `~/.config/lupus/profiles.json` (`$XDG_CONFIG_HOME` respected, `%APPDATA%\lupus` on Windows). There is no loader for `lupus.config.json`, despite stale comments in `.env.example` and `.gitignore`.
- TUI settings persist to `~/.config/lupus/tui.json`. Press `r` in the UI to reload config manually; AI parameter changes apply next turn.
- Replays are written to `./replays/*.jsonl`. Set `LUPUS_DEBUG=1` to log sanitized HTTP traffic to `logs/lupus-ai.jsonl`. Both directories are gitignored.
- The `demo` profile needs no API key, so use `bun run tui -- --demo` for UI work.

## Conventions

- Conventional Commits with scopes, e.g. `feat(tui): ...`, `fix(ai): ...`.
- User-facing TUI strings and project docs are Chinese; code identifiers and code comments are English. Match the surrounding language.
- TypeScript is strict with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`; relative imports include the `.ts`/`.tsx` extension. Workspace packages export `src/index.ts` directly, so there is no package build step.
