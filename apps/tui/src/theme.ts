import type { Role } from "@lupus/protocol";
import type { TerminalColors } from "@opentui/core";
import { createContext, createElement, useContext, type ReactNode } from "react";

export type ThemeId =
  | "system"
  | "lupus"
  | "catppuccin-mocha"
  | "catppuccin-macchiato"
  | "catppuccin-frappe"
  | "tokyo-night"
  | "gruvbox-dark"
  | "rose-pine";

export interface ThemePalette {
  id: ThemeId;
  name: string;
  bg: {
    canvas: string;
    panel: string;
    surface: string;
    elevated: string;
    wolfTint: string;
    lastWordsTint: string;
    errorTint: string;
  };
  border: {
    subtle: string;
    strong: string;
    focus: string;
  };
  ink: {
    primary: string;
    secondary: string;
    muted: string;
    faint: string;
    inverse: string;
    wolfBody: string;
    lastWordsBody: string;
  };
  accent: {
    gold: string;
    crimson: string;
    sage: string;
    slateBlue: string;
    plum: string;
    amber: string;
  };
  roles: Record<Role, string>;
}

function withRoles(palette: Omit<ThemePalette, "roles">): ThemePalette {
  return {
    ...palette,
    roles: {
      werewolf: palette.accent.crimson,
      villager: palette.accent.sage,
      seer: palette.accent.slateBlue,
      witch: palette.accent.plum,
      hunter: palette.accent.gold,
    },
  };
}

function parseHexRgb(hex: string | null | undefined): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}

function mixHex(baseHex: string, targetHex: string, weight: number): string {
  const a = parseHexRgb(baseHex);
  const b = parseHexRgb(targetHex);
  if (!a || !b) return baseHex;
  const w = Math.max(0, Math.min(1, weight));
  return toHex(
    a[0] + (b[0] - a[0]) * w,
    a[1] + (b[1] - a[1]) * w,
    a[2] + (b[2] - a[2]) * w,
  );
}

/**
 * Builds an OpenCode-style adaptive `system` theme from the host terminal's OSC palette.
 * - Uses `"transparent"` for the main canvas so terminal background / opacity shines through.
 * - Derives subtle stepped panel/surface/border tones by blending terminal bg + fg.
 * - Uses the terminal's own ANSI 16 accent colors when detected, with safe ANSI fallbacks.
 */
export function buildSystemTheme(terminal?: TerminalColors | null): ThemePalette {
  const bgHex = parseHexRgb(terminal?.defaultBackground)
    ? terminal!.defaultBackground!
    : null;
  const fgHex = parseHexRgb(terminal?.defaultForeground)
    ? terminal!.defaultForeground!
    : null;
  const pal = terminal?.palette ?? [];

  const pickAnsi = (idx: number, brightIdx: number, fallback: string): string => {
    const primary = pal[idx];
    if (parseHexRgb(primary)) return primary!;
    const bright = pal[brightIdx];
    if (parseHexRgb(bright)) return bright!;
    return fallback;
  };

  const crimson = pickAnsi(1, 9, "red");
  const sage = pickAnsi(2, 10, "green");
  const gold = pickAnsi(3, 11, "yellow");
  const slateBlue = pickAnsi(4, 12, "blue");
  const plum = pickAnsi(5, 13, "magenta");
  const amber = pickAnsi(11, 3, "yellow");

  if (bgHex && fgHex) {
    return withRoles({
      id: "system",
      name: "System",
      bg: {
        canvas: "transparent",
        panel: mixHex(bgHex, fgHex, 0.04),
        surface: mixHex(bgHex, fgHex, 0.07),
        elevated: mixHex(bgHex, fgHex, 0.13),
        wolfTint: parseHexRgb(crimson) ? mixHex(bgHex, crimson, 0.1) : mixHex(bgHex, fgHex, 0.07),
        lastWordsTint: parseHexRgb(plum) ? mixHex(bgHex, plum, 0.1) : mixHex(bgHex, fgHex, 0.07),
        errorTint: parseHexRgb(crimson) ? mixHex(bgHex, crimson, 0.14) : mixHex(bgHex, fgHex, 0.09),
      },
      border: {
        subtle: mixHex(bgHex, fgHex, 0.14),
        strong: mixHex(bgHex, fgHex, 0.24),
        focus: gold,
      },
      ink: {
        primary: fgHex,
        secondary: mixHex(fgHex, bgHex, 0.25),
        muted: mixHex(fgHex, bgHex, 0.48),
        faint: mixHex(fgHex, bgHex, 0.65),
        inverse: bgHex,
        wolfBody: parseHexRgb(crimson) ? mixHex(fgHex, crimson, 0.18) : fgHex,
        lastWordsBody: parseHexRgb(plum) ? mixHex(fgHex, plum, 0.15) : fgHex,
      },
      accent: {
        gold,
        crimson,
        sage,
        slateBlue,
        plum,
        amber,
      },
    });
  }

  // Fallback when terminal does not reply to OSC 10/11 queries: transparent canvas + ANSI colors
  return withRoles({
    id: "system",
    name: "System",
    bg: {
      canvas: "transparent",
      panel: "transparent",
      surface: "black",
      elevated: "brightBlack",
      wolfTint: "black",
      lastWordsTint: "black",
      errorTint: "black",
    },
    border: {
      subtle: "brightBlack",
      strong: "gray",
      focus: gold,
    },
    ink: {
      primary: "white",
      secondary: "brightWhite",
      muted: "gray",
      faint: "brightBlack",
      inverse: "black",
      wolfBody: "white",
      lastWordsBody: "white",
    },
    accent: {
      gold,
      crimson,
      sage,
      slateBlue,
      plum,
      amber,
    },
  });
}

export const THEMES: Record<ThemeId, ThemePalette> = {
  system: buildSystemTheme(null),

  lupus: withRoles({
    id: "lupus",
    name: "Lupus Obsidian",
    bg: {
      canvas: "#0E1014",
      panel: "#14161B",
      surface: "#191C23",
      elevated: "#222631",
      wolfTint: "#1C1518",
      lastWordsTint: "#181620",
      errorTint: "#231518",
    },
    border: {
      subtle: "#242832",
      strong: "#323846",
      focus: "#D4A359",
    },
    ink: {
      primary: "#E4E2DC",
      secondary: "#9CA0AA",
      muted: "#5F6572",
      faint: "#3F4450",
      inverse: "#0E1014",
      wolfBody: "#E5C9CC",
      lastWordsBody: "#DCD8E8",
    },
    accent: {
      gold: "#D4A359",
      crimson: "#D96B73",
      sage: "#86B88C",
      slateBlue: "#7AA2D4",
      plum: "#A98FD6",
      amber: "#D98A54",
    },
  }),

  "catppuccin-mocha": withRoles({
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    bg: {
      canvas: "#11111B", // Crust
      panel: "#181825", // Mantle
      surface: "#1E1E2E", // Base
      elevated: "#313244", // Surface0
      wolfTint: "#251A24",
      lastWordsTint: "#211C2D",
      errorTint: "#2A1822",
    },
    border: {
      subtle: "#313244", // Surface0
      strong: "#45475A", // Surface1
      focus: "#CBA6F7", // Mauve
    },
    ink: {
      primary: "#CDD6F4", // Text
      secondary: "#A6ADC8", // Subtext0
      muted: "#6C7086", // Overlay0
      faint: "#585B70", // Surface2
      inverse: "#11111B", // Crust
      wolfBody: "#F2CDCD", // Flamingo
      lastWordsBody: "#DCD6F7",
    },
    accent: {
      gold: "#F9E2AF", // Yellow
      crimson: "#F38BA8", // Red
      sage: "#A6E3A1", // Green
      slateBlue: "#89B4FA", // Blue
      plum: "#CBA6F7", // Mauve
      amber: "#FAB387", // Peach
    },
  }),

  "catppuccin-macchiato": withRoles({
    id: "catppuccin-macchiato",
    name: "Catppuccin Macchiato",
    bg: {
      canvas: "#181926", // Crust
      panel: "#1E2030", // Mantle
      surface: "#24273A", // Base
      elevated: "#363A4F", // Surface0
      wolfTint: "#2D202C",
      lastWordsTint: "#272338",
      errorTint: "#311E28",
    },
    border: {
      subtle: "#363A4F", // Surface0
      strong: "#494D64", // Surface1
      focus: "#C6A0F6", // Mauve
    },
    ink: {
      primary: "#CAD3F5", // Text
      secondary: "#A5ADCB", // Subtext0
      muted: "#6E738D", // Overlay0
      faint: "#5B6078", // Surface2
      inverse: "#181926", // Crust
      wolfBody: "#F0C6C6", // Flamingo
      lastWordsBody: "#D7D2F5",
    },
    accent: {
      gold: "#EED49F", // Yellow
      crimson: "#ED8796", // Red
      sage: "#A6DA95", // Green
      slateBlue: "#8AADF4", // Blue
      plum: "#C6A0F6", // Mauve
      amber: "#F5A97F", // Peach
    },
  }),

  "catppuccin-frappe": withRoles({
    id: "catppuccin-frappe",
    name: "Catppuccin Frappé",
    bg: {
      canvas: "#232634", // Crust
      panel: "#292C3C", // Mantle
      surface: "#303446", // Base
      elevated: "#414559", // Surface0
      wolfTint: "#382B36",
      lastWordsTint: "#322F44",
      errorTint: "#3B2832",
    },
    border: {
      subtle: "#414559", // Surface0
      strong: "#51576D", // Surface1
      focus: "#CA9EE6", // Mauve
    },
    ink: {
      primary: "#C6D0F5", // Text
      secondary: "#A5ADCE", // Subtext0
      muted: "#737994", // Overlay0
      faint: "#626880", // Surface2
      inverse: "#232634", // Crust
      wolfBody: "#EEBEBE", // Flamingo
      lastWordsBody: "#D4D0F0",
    },
    accent: {
      gold: "#E5C890", // Yellow
      crimson: "#E78284", // Red
      sage: "#A6D189", // Green
      slateBlue: "#8CAAEE", // Blue
      plum: "#CA9EE6", // Mauve
      amber: "#EF9F76", // Peach
    },
  }),

  "tokyo-night": withRoles({
    id: "tokyo-night",
    name: "Tokyo Night",
    bg: {
      canvas: "#16161E",
      panel: "#1A1B26",
      surface: "#1F2335",
      elevated: "#292E42",
      wolfTint: "#261B26",
      lastWordsTint: "#201E30",
      errorTint: "#2B1922",
    },
    border: {
      subtle: "#292E42",
      strong: "#3B4261",
      focus: "#7AA2F7",
    },
    ink: {
      primary: "#C0CAF5",
      secondary: "#A9B1D6",
      muted: "#565F89",
      faint: "#414868",
      inverse: "#16161E",
      wolfBody: "#E6B8C4",
      lastWordsBody: "#D5D9F2",
    },
    accent: {
      gold: "#E0AF68",
      crimson: "#F7768E",
      sage: "#9ECE6A",
      slateBlue: "#7AA2F7",
      plum: "#BB9AF7",
      amber: "#FF9E64",
    },
  }),

  "gruvbox-dark": withRoles({
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    bg: {
      canvas: "#1D2021",
      panel: "#282828",
      surface: "#32302F",
      elevated: "#3C3836",
      wolfTint: "#332220",
      lastWordsTint: "#2F262C",
      errorTint: "#38201E",
    },
    border: {
      subtle: "#3C3836",
      strong: "#504945",
      focus: "#FABD2F",
    },
    ink: {
      primary: "#EBDBB2",
      secondary: "#BDAE93",
      muted: "#928374",
      faint: "#665C54",
      inverse: "#1D2021",
      wolfBody: "#F2C6BC",
      lastWordsBody: "#E5D3DC",
    },
    accent: {
      gold: "#FABD2F",
      crimson: "#FB4934",
      sage: "#B8BB26",
      slateBlue: "#83A598",
      plum: "#D3869B",
      amber: "#FE8019",
    },
  }),

  "rose-pine": withRoles({
    id: "rose-pine",
    name: "Rosé Pine",
    bg: {
      canvas: "#191724",
      panel: "#1F1D2E",
      surface: "#26233A",
      elevated: "#332F4A",
      wolfTint: "#2E1F2E",
      lastWordsTint: "#28223C",
      errorTint: "#321D29",
    },
    border: {
      subtle: "#2A273F",
      strong: "#403D52",
      focus: "#EBBCBA",
    },
    ink: {
      primary: "#E0DEF4",
      secondary: "#908CAA",
      muted: "#6E6A86",
      faint: "#524F67",
      inverse: "#191724",
      wolfBody: "#F2C6D2",
      lastWordsBody: "#DFD7F4",
    },
    accent: {
      gold: "#F6C177",
      crimson: "#EB6F92",
      sage: "#9CCFD8",
      slateBlue: "#3E8FB0",
      plum: "#C4A7E7",
      amber: "#EA9A97",
    },
  }),
};

export const THEME_IDS: ThemeId[] = [
  "system",
  "lupus",
  "catppuccin-mocha",
  "catppuccin-macchiato",
  "catppuccin-frappe",
  "tokyo-night",
  "gruvbox-dark",
  "rose-pine",
];

export const DEFAULT_THEME_ID: ThemeId = "lupus";
export const DEFAULT_THEME: ThemePalette = THEMES[DEFAULT_THEME_ID];

// Backward-compatible default exports
export const THEME = DEFAULT_THEME;
export const ROLE_COLORS = DEFAULT_THEME.roles;

const THEME_ALIASES: Record<string, ThemeId> = {
  system: "system",
  terminal: "system",
  auto: "system",
  lupus: "lupus",
  obsidian: "lupus",
  default: "lupus",
  "catppuccin-mocha": "catppuccin-mocha",
  mocha: "catppuccin-mocha",
  catppuccin: "catppuccin-mocha",
  "catppuccin-macchiato": "catppuccin-macchiato",
  macchiato: "catppuccin-macchiato",
  "catppuccin-frappe": "catppuccin-frappe",
  "catppuccin-frappé": "catppuccin-frappe",
  frappe: "catppuccin-frappe",
  "frappé": "catppuccin-frappe",
  "tokyo-night": "tokyo-night",
  tokyonight: "tokyo-night",
  tokyo: "tokyo-night",
  "gruvbox-dark": "gruvbox-dark",
  gruvbox: "gruvbox-dark",
  "rose-pine": "rose-pine",
  rosepine: "rose-pine",
  "rosé-pine": "rose-pine",
};

export function resolveThemeId(raw?: string | null): ThemeId {
  if (!raw) return DEFAULT_THEME_ID;
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return THEME_ALIASES[normalized] ?? DEFAULT_THEME_ID;
}

export function nextThemeId(current: ThemeId, dir: -1 | 1 = 1): ThemeId {
  const idx = THEME_IDS.indexOf(current);
  const safeIdx = idx >= 0 ? idx : 0;
  return THEME_IDS[(safeIdx + dir + THEME_IDS.length) % THEME_IDS.length]!;
}

/**
 * Single-width geometric glyphs — consistent alignment across all terminal emulators.
 */
export const GLYPH = {
  alive: "●",
  dead: "×",
  selected: "▸",
  bar: "▍",
  diamond: "◆",
  diamondOpen: "◇",
  target: "◈",
  arrow: "→",
  night: "☾",
  day: "☀",
  dot: "·",
  pause: "◌",
  play: "▸",
  check: "✓",
  warn: "!",
  thinking: "⋯",
} as const;

interface ThemeContextValue {
  theme: ThemePalette;
  themeId: ThemeId;
  setThemeId: (id: ThemeId) => void;
  cycleTheme: (dir?: -1 | 1) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  themeId: DEFAULT_THEME_ID,
  setThemeId: () => {},
  cycleTheme: () => {},
});

export function ThemeProvider({
  themeId,
  onChangeTheme,
  systemPalette,
  children,
}: {
  themeId: ThemeId;
  onChangeTheme: (id: ThemeId) => void;
  systemPalette?: TerminalColors | null;
  children: ReactNode;
}) {
  const theme =
    themeId === "system"
      ? buildSystemTheme(systemPalette)
      : THEMES[themeId] ?? DEFAULT_THEME;
  return createElement(
    ThemeContext.Provider,
    {
      value: {
        theme,
        themeId: theme.id,
        setThemeId: onChangeTheme,
        cycleTheme: (dir = 1) => onChangeTheme(nextThemeId(theme.id, dir)),
      },
    },
    children,
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
