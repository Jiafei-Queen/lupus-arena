import { existsSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import {
  discoverLineupProfilesResult,
  getEnvConfigPath,
  getLocalProfilesConfigPath,
  getProfilesConfigPath,
  getTuiConfigPath,
  loadTuiSettingsResult,
  parseDotEnv,
  type LineupProfile,
  type TuiSettings,
} from "./config.ts";

export type ConfigFileKind = "tui" | "profiles" | "env";

export interface ConfigNotice {
  level: "info" | "error";
  shortLabel: string;
  message: string;
}

export interface ConfigReloadEvent {
  kind: ConfigFileKind;
  filePath: string;
  fileName: string;
  manual: boolean;
  settings?: TuiSettings;
  profiles?: LineupProfile[];
  error?: string;
  timestamp: string;
}

export interface ConfigHotReloaderOptions {
  tuiConfigPath?: string;
  profilesConfigPath?: string;
  localProfilesConfigPath?: string;
  envConfigPath?: string;
  env?: NodeJS.ProcessEnv;
  debounceMs?: number;
  fallbackPollMs?: number;
  onReload: (event: ConfigReloadEvent) => void;
}

interface WatchedTarget {
  kind: ConfigFileKind;
  filePath: string;
  dirPath: string;
  fileName: string;
}

function readRawFileOrNull(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

function getFileStamp(filePath: string): string {
  if (!existsSync(filePath)) return "missing";
  try {
    const st = statSync(filePath);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "missing";
  }
}

export class ConfigHotReloader {
  private readonly tuiConfigPath: string;
  private readonly profilesConfigPath: string;
  private readonly localProfilesConfigPath: string;
  private readonly envConfigPath: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly debounceMs: number;
  private readonly fallbackPollMs: number;
  private readonly onReload: (event: ConfigReloadEvent) => void;

  private readonly targets: WatchedTarget[];
  private readonly dirTargets = new Map<string, WatchedTarget[]>();
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly debounceTimers = new Map<ConfigFileKind, ReturnType<typeof setTimeout>>();
  private readonly pollStamps = new Map<string, string>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  private closed = false;
  private started = false;

  // Baseline raw snapshots for deduplication and self-write suppression
  private lastTuiRaw: string | null = null;
  private lastTuiErrorRaw: string | null | undefined = undefined;
  private tuiHadError = false;

  private lastProfilesKey: string | null = null;
  private lastProfilesErrorKey: string | undefined = undefined;
  private profilesHadError = false;

  private lastEnvRaw: string | null = null;
  private prevDotEnv: Record<string, string> = {};
  private readonly preDotEnvValues = new Map<string, string | undefined>();

  constructor(options: ConfigHotReloaderOptions) {
    this.env = options.env ?? process.env;
    this.tuiConfigPath = resolve(options.tuiConfigPath ?? getTuiConfigPath(process.platform, this.env));
    this.profilesConfigPath = resolve(
      options.profilesConfigPath ?? getProfilesConfigPath(process.platform, this.env),
    );
    this.localProfilesConfigPath = resolve(
      options.localProfilesConfigPath ?? getLocalProfilesConfigPath(),
    );
    this.envConfigPath = resolve(options.envConfigPath ?? getEnvConfigPath());
    this.debounceMs = Math.max(0, options.debounceMs ?? 120);
    this.fallbackPollMs = Math.max(0, options.fallbackPollMs ?? 1000);
    this.onReload = options.onReload;

    const rawTargets: Array<{ kind: ConfigFileKind; filePath: string }> = [
      { kind: "tui", filePath: this.tuiConfigPath },
      { kind: "profiles", filePath: this.localProfilesConfigPath },
      { kind: "profiles", filePath: this.profilesConfigPath },
      { kind: "env", filePath: this.envConfigPath },
    ];

    const seenPaths = new Set<string>();
    this.targets = [];
    for (const item of rawTargets) {
      if (seenPaths.has(item.filePath)) continue;
      seenPaths.add(item.filePath);
      const target: WatchedTarget = {
        kind: item.kind,
        filePath: item.filePath,
        dirPath: dirname(item.filePath),
        fileName: basename(item.filePath),
      };
      this.targets.push(target);
      const list = this.dirTargets.get(target.dirPath) ?? [];
      list.push(target);
      this.dirTargets.set(target.dirPath, list);
    }
  }

  getPaths(): {
    tuiConfigPath: string;
    profilesConfigPath: string;
    localProfilesConfigPath: string;
    envConfigPath: string;
  } {
    return {
      tuiConfigPath: this.tuiConfigPath,
      profilesConfigPath: this.profilesConfigPath,
      localProfilesConfigPath: this.localProfilesConfigPath,
      envConfigPath: this.envConfigPath,
    };
  }

  start(): void {
    if (this.closed || this.started) return;
    this.started = true;

    this.seedSnapshots();
    this.ensureWatchers();
  }

  /**
   * Records content written internally by the TUI itself so the subsequent
   * filesystem watch notification is suppressed and does not echo back.
   */
  notifyInternalWrite(filePath: string, serializedContent: string): void {
    if (this.closed) return;
    const normalized = resolve(filePath);
    if (normalized === this.tuiConfigPath) {
      this.lastTuiRaw = serializedContent;
      this.lastTuiErrorRaw = undefined;
      this.tuiHadError = false;
      this.pollStamps.set(normalized, getFileStamp(normalized));
    }
    this.ensureWatchers();
  }

  /**
   * Triggers an immediate manual reload of `.env`, `tui.json`, and profiles config.
   */
  reloadNow(): void {
    if (this.closed) return;
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.ensureWatchers();

    const envChanged = this.applyDotEnvIfChanged(true);
    const tuiRes = loadTuiSettingsResult(this.tuiConfigPath, this.env);
    const profilesRes = discoverLineupProfilesResult({
      localProfilesPath: this.localProfilesConfigPath,
      profilesPath: this.profilesConfigPath,
      env: this.env,
    });

    if (tuiRes.ok) {
      this.lastTuiRaw = tuiRes.rawText;
      this.lastTuiErrorRaw = undefined;
      this.tuiHadError = false;
    } else {
      this.lastTuiErrorRaw = tuiRes.rawText;
      this.tuiHadError = true;
    }

    if (profilesRes.ok) {
      this.lastProfilesKey = this.makeProfilesKey(profilesRes.sourcePath, profilesRes.rawText);
      this.lastProfilesErrorKey = undefined;
      this.profilesHadError = false;
    } else {
      this.lastProfilesErrorKey = this.makeProfilesKey(profilesRes.sourcePath, profilesRes.rawText);
      this.profilesHadError = true;
    }

    const now = new Date().toISOString();

    if (!tuiRes.ok) {
      this.emit({
        kind: "tui",
        filePath: this.tuiConfigPath,
        fileName: basename(this.tuiConfigPath),
        manual: true,
        profiles: profilesRes.ok ? profilesRes.profiles : undefined,
        error: tuiRes.error,
        timestamp: now,
      });
      return;
    }

    if (!profilesRes.ok) {
      this.emit({
        kind: "profiles",
        filePath: profilesRes.sourcePath,
        fileName: basename(profilesRes.sourcePath),
        manual: true,
        settings: tuiRes.settings,
        error: profilesRes.error,
        timestamp: now,
      });
      return;
    }

    const activeFile = envChanged
      ? this.envConfigPath
      : profilesRes.sourcePath ?? this.tuiConfigPath;
    const kind: ConfigFileKind = envChanged ? "env" : "tui";

    this.emit({
      kind,
      filePath: activeFile,
      fileName: basename(activeFile),
      manual: true,
      settings: tuiRes.settings,
      profiles: profilesRes.profiles,
      timestamp: now,
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;

    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();

    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }

    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        // Ignore close errors
      }
    }
    this.watchers.clear();
  }

  private seedSnapshots(): void {
    this.lastTuiRaw = readRawFileOrNull(this.tuiConfigPath);
    this.lastProfilesKey = this.readActiveProfilesKey();
    this.lastEnvRaw = readRawFileOrNull(this.envConfigPath);

    if (this.lastEnvRaw !== null) {
      this.prevDotEnv = parseDotEnv(this.lastEnvRaw);
      for (const [k, v] of Object.entries(this.prevDotEnv)) {
        // If current env equals the .env value, treat it as originating from .env (no shell override).
        // Otherwise preserve the shell override as the baseline.
        this.preDotEnvValues.set(k, this.env[k] === v ? undefined : this.env[k]);
      }
    }

    for (const target of this.targets) {
      this.pollStamps.set(target.filePath, getFileStamp(target.filePath));
    }
  }

  private makeProfilesKey(sourcePath: string | null, rawText: string | null): string {
    return `${sourcePath ?? "none"}::${rawText ?? ""}`;
  }

  private readActiveProfilesKey(): string {
    if (existsSync(this.localProfilesConfigPath)) {
      return this.makeProfilesKey(
        this.localProfilesConfigPath,
        readRawFileOrNull(this.localProfilesConfigPath),
      );
    }
    if (existsSync(this.profilesConfigPath)) {
      return this.makeProfilesKey(
        this.profilesConfigPath,
        readRawFileOrNull(this.profilesConfigPath),
      );
    }
    return this.makeProfilesKey(null, null);
  }

  private ensureWatchers(): void {
    if (this.closed) return;

    let hasUnwatched = false;
    for (const [dirPath, targets] of this.dirTargets.entries()) {
      if (this.watchers.has(dirPath)) continue;
      if (!existsSync(dirPath)) {
        hasUnwatched = true;
        continue;
      }

      try {
        const watcher = watch(dirPath, { persistent: false }, (_eventType, filename) => {
          if (this.closed) return;
          if (!filename) {
            for (const t of targets) {
              this.scheduleReload(t.kind);
            }
            return;
          }
          const changedName = basename(filename.toString());
          for (const t of targets) {
            if (t.fileName === changedName) {
              this.scheduleReload(t.kind);
            }
          }
        });

        watcher.on("error", () => {
          try {
            watcher.close();
          } catch {
            // ignore
          }
          this.watchers.delete(dirPath);
          this.ensureFallbackPolling();
        });

        this.watchers.set(dirPath, watcher);
      } catch {
        hasUnwatched = true;
      }
    }

    if (hasUnwatched) {
      this.ensureFallbackPolling();
    } else if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private ensureFallbackPolling(): void {
    if (this.closed || this.fallbackPollMs <= 0 || this.pollTimer !== null) return;
    this.pollTimer = setInterval(() => {
      if (this.closed) return;

      for (const target of this.targets) {
        if (this.watchers.has(target.dirPath)) {
          this.pollStamps.set(target.filePath, getFileStamp(target.filePath));
          continue;
        }
        const stamp = getFileStamp(target.filePath);
        const prev = this.pollStamps.get(target.filePath);
        if (prev !== stamp) {
          this.pollStamps.set(target.filePath, stamp);
          this.scheduleReload(target.kind);
        }
      }

      this.ensureWatchers();
    }, this.fallbackPollMs);
    this.pollTimer.unref?.();
  }

  private scheduleReload(kind: ConfigFileKind): void {
    if (this.closed) return;
    const existing = this.debounceTimers.get(kind);
    if (existing !== undefined) {
      clearTimeout(existing);
    }

    if (this.debounceMs === 0) {
      this.handleKindChange(kind);
      return;
    }

    const timer = setTimeout(() => {
      this.debounceTimers.delete(kind);
      if (!this.closed) {
        this.handleKindChange(kind);
      }
    }, this.debounceMs);
    timer.unref?.();
    this.debounceTimers.set(kind, timer);
  }

  private handleKindChange(kind: ConfigFileKind): void {
    if (this.closed) return;
    switch (kind) {
      case "tui":
        this.handleTuiChange();
        break;
      case "profiles":
        this.handleProfilesChange();
        break;
      case "env":
        this.handleEnvChange();
        break;
    }
  }

  private handleTuiChange(): void {
    const res = loadTuiSettingsResult(this.tuiConfigPath, this.env);
    const now = new Date().toISOString();

    if (!res.ok) {
      if (this.tuiHadError && this.lastTuiErrorRaw === res.rawText) {
        return;
      }
      this.tuiHadError = true;
      this.lastTuiErrorRaw = res.rawText;
      this.emit({
        kind: "tui",
        filePath: this.tuiConfigPath,
        fileName: basename(this.tuiConfigPath),
        manual: false,
        error: res.error,
        timestamp: now,
      });
      return;
    }

    const unchanged = res.rawText === this.lastTuiRaw;
    if (unchanged && !this.tuiHadError) {
      return;
    }

    this.lastTuiRaw = res.rawText;
    this.lastTuiErrorRaw = undefined;
    this.tuiHadError = false;

    this.emit({
      kind: "tui",
      filePath: this.tuiConfigPath,
      fileName: basename(this.tuiConfigPath),
      manual: false,
      settings: res.settings,
      timestamp: now,
    });
  }

  private handleProfilesChange(): void {
    const res = discoverLineupProfilesResult({
      localProfilesPath: this.localProfilesConfigPath,
      profilesPath: this.profilesConfigPath,
      env: this.env,
    });
    const now = new Date().toISOString();

    if (!res.ok) {
      const errKey = this.makeProfilesKey(res.sourcePath, res.rawText);
      if (this.profilesHadError && this.lastProfilesErrorKey === errKey) {
        return;
      }
      this.profilesHadError = true;
      this.lastProfilesErrorKey = errKey;
      this.emit({
        kind: "profiles",
        filePath: res.sourcePath,
        fileName: basename(res.sourcePath),
        manual: false,
        error: res.error,
        timestamp: now,
      });
      return;
    }

    const nextKey = this.makeProfilesKey(res.sourcePath, res.rawText);
    if (nextKey === this.lastProfilesKey && !this.profilesHadError) {
      return;
    }

    this.lastProfilesKey = nextKey;
    this.lastProfilesErrorKey = undefined;
    this.profilesHadError = false;

    const reportedPath = res.sourcePath ?? this.profilesConfigPath;
    this.emit({
      kind: "profiles",
      filePath: reportedPath,
      fileName: basename(reportedPath),
      manual: false,
      profiles: res.profiles,
      timestamp: now,
    });
  }

  private applyDotEnvIfChanged(force = false): boolean {
    const raw = readRawFileOrNull(this.envConfigPath);
    if (!force && raw === this.lastEnvRaw) {
      return false;
    }

    const changed = raw !== this.lastEnvRaw;
    this.lastEnvRaw = raw;

    const nextDotEnv = raw !== null ? parseDotEnv(raw) : {};

    // Restore or delete keys removed from .env
    for (const prevKey of Object.keys(this.prevDotEnv)) {
      if (!(prevKey in nextDotEnv)) {
        const baseline = this.preDotEnvValues.get(prevKey);
        if (baseline === undefined) {
          delete this.env[prevKey];
        } else {
          this.env[prevKey] = baseline;
        }
      }
    }

    // Apply added or modified keys from .env
    for (const [key, val] of Object.entries(nextDotEnv)) {
      if (!(key in this.prevDotEnv) && !this.preDotEnvValues.has(key)) {
        this.preDotEnvValues.set(key, this.env[key]);
      }
      if (this.prevDotEnv[key] !== val || this.env[key] !== val) {
        this.env[key] = val;
      }
    }

    this.prevDotEnv = nextDotEnv;
    return changed;
  }

  private handleEnvChange(): void {
    const changed = this.applyDotEnvIfChanged(false);
    if (!changed) return;

    const tuiRes = loadTuiSettingsResult(this.tuiConfigPath, this.env);
    const profilesRes = discoverLineupProfilesResult({
      localProfilesPath: this.localProfilesConfigPath,
      profilesPath: this.profilesConfigPath,
      env: this.env,
    });

    this.emit({
      kind: "env",
      filePath: this.envConfigPath,
      fileName: basename(this.envConfigPath),
      manual: false,
      settings: tuiRes.ok ? tuiRes.settings : undefined,
      profiles: profilesRes.ok ? profilesRes.profiles : undefined,
      timestamp: new Date().toISOString(),
    });
  }

  private emit(event: ConfigReloadEvent): void {
    if (this.closed) return;
    this.onReload(event);
  }
}

export function createConfigHotReloader(
  options: ConfigHotReloaderOptions,
): ConfigHotReloader {
  const reloader = new ConfigHotReloader(options);
  reloader.start();
  return reloader;
}
