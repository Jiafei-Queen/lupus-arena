import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  GameEventSchema,
  type GameEvent,
  type PlayerKind,
  type PresetId,
  type SeatId,
} from "@lupus/protocol";

export interface GameReplayMeta {
  kind: "meta";
  version: 1;
  gameId: string;
  presetId: PresetId;
  seed: number;
  createdAt: string;
  players: Array<{ seat: SeatId; name: string; kind: PlayerKind }>;
}

export interface GameReplay {
  meta: GameReplayMeta;
  events: GameEvent[];
}

export interface EventStore {
  init(meta: Omit<GameReplayMeta, "kind" | "version">): Promise<void>;
  append(events: readonly GameEvent[]): Promise<void>;
  getEvents(): readonly GameEvent[];
}

export class MemoryEventStore implements EventStore {
  private meta: GameReplayMeta | null = null;
  private readonly events: GameEvent[] = [];

  async init(meta: Omit<GameReplayMeta, "kind" | "version">): Promise<void> {
    this.meta = { ...meta, kind: "meta", version: 1 };
  }

  async append(events: readonly GameEvent[]): Promise<void> {
    this.events.push(...events);
  }

  getMeta(): GameReplayMeta | null {
    return this.meta;
  }

  getEvents(): readonly GameEvent[] {
    return this.events;
  }
}

export class JsonlEventStore implements EventStore {
  readonly filePath: string;
  private readonly events: GameEvent[] = [];

  constructor(options: { dir: string; gameId: string } | { filePath: string }) {
    this.filePath =
      "filePath" in options
        ? options.filePath
        : join(options.dir, `${options.gameId}.jsonl`);
  }

  async init(meta: Omit<GameReplayMeta, "kind" | "version">): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const header: GameReplayMeta = { ...meta, kind: "meta", version: 1 };
    await writeFile(this.filePath, `${JSON.stringify(header)}\n`, "utf8");
  }

  async append(events: readonly GameEvent[]): Promise<void> {
    if (events.length === 0) return;
    this.events.push(...events);
    const lines = events
      .map((e) => JSON.stringify({ kind: "event", event: e }))
      .join("\n");
    await appendFile(this.filePath, `${lines}\n`, "utf8");
  }

  getEvents(): readonly GameEvent[] {
    return this.events;
  }
}

export async function readJsonlReplay(filePath: string): Promise<GameReplay> {
  const raw = await readFile(filePath, "utf8");
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    throw new Error(`Empty replay file: ${filePath}`);
  }

  const first = JSON.parse(lines[0]!) as GameReplayMeta;
  if (first.kind !== "meta") {
    throw new Error(`Invalid replay header in ${filePath}`);
  }

  const events: GameEvent[] = [];
  for (let i = 1; i < lines.length; i++) {
    const parsed = JSON.parse(lines[i]!) as { kind: string; event: unknown };
    if (parsed.kind === "event") {
      events.push(GameEventSchema.parse(parsed.event));
    }
  }

  return { meta: first, events };
}
