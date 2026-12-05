import type { Role } from "@lupus/protocol";
import type { BorderCharacters, TerminalColors } from "@opentui/core";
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
    /** Deepest backdrop & gutter between floating cards */
    canvas: string;
    /** Primary card / pane surface */
    panel: string;
    /** Raised surface (pane headers, speech cards, inset cards) */
    surface: string;
    /** Active selection, focused header, keycap, input field */
    elevated: string;
    /** Quiet recessed block for AI thoughts */
    thoughtTint: string;
    /** Atmospheric midnight wash for Night banners & pills */
    nightTint: string;
    /** Warm dawn wash for Day banners & pills */
    dayTint: string;
    /** Crimson velvet wash for wolf secret chat */
    wolfTint: string;
    /** Twilight plum wash for last words */
    lastWordsTint: string;
    /** Warm ember wash for PK speeches */
    pkTint: string;
    /** Crimson wash for error banners */
    errorTint: string;
    /** Soft sage wash for victory / positive banners */
    successTint: string;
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
  accentTint: {
    gold: string;
    crimson: string;
    sage: string;
    slateBlue: string;
    plum: string;
    amber: string;
  };
  roles: Record<Role, string>;
  roleTint: Record<Role, string>;
}

/**
 * Solid geometric left accent bar characters (replaces thin box-drawing `│`).
 * Used with `border={["left"]}` so multi-line wrapped blocks get a crisp color stripe.
 */
export const BLOCK_RAIL_CHARS: BorderCharacters = {
  topLeft: "▍",
  topRight: " ",
  bottomLeft: "▍",
  bottomRight: " ",
  horizontal: " ",
  vertical: "▍",
  topT: "▍",
  bottomT: "▍",
  leftT: "▍",
  rightT: " ",
  cross: "▍",
};

export const THICK_RAIL_CHARS: BorderCharacters = {
  topLeft: "▌",
  topRight: " ",
  bottomLeft: "▌",
  bottomRight: " ",
  horizontal: " ",
  vertical: "▌",
  topT: "▌",
  bottomT: "▌",
  leftT: "▌",
  rightT: " ",
  cross: "▌",
};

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

function softTint(baseBg: string, accent: string, fallbackBg: string, weight = 0.2): string {
  if (parseHexRgb(baseBg) && parseHexRgb(accent)) {
    return mixHex(baseBg, accent, weight);
  }
  return fallbackBg;
}

type RawThemePalette = Omit<ThemePalette, "roles" | "roleTint" | "accentTint">;

function withRoles(palette: RawThemePalette): ThemePalette {
  const tintBase = parseHexRgb(palette.bg.panel)
    ? palette.bg.panel
    : palette.bg.surface;
  const fallbackPillBg = palette.bg.elevated;

  const accentTint = {
    gold: softTint(tintBase, palette.accent.gold, fallbackPillBg, 0.2),
    crimson: softTint(tintBase, palette.accent.crimson, fallbackPillBg, 0.22),
    sage: softTint(tintBase, palette.accent.sage, fallbackPillBg, 0.2),
    slateBlue: softTint(tintBase, palette.accent.slateBlue, fallbackPillBg, 0.22),
    plum: softTint(tintBase, palette.accent.plum, fallbackPillBg, 0.22),
    amber: softTint(tintBase, palette.accent.amber, fallbackPillBg, 0.2),
  };

  const roles: Record<Role, string> = {
    werewolf: palette.accent.crimson,
    villager: palette.accent.sage,
    seer: palette.accent.slateBlue,
    witch: palette.accent.plum,
    hunter: palette.accent.gold,
  };

  const roleTint: Record<Role, string> = {
    werewolf: accentTint.crimson,
    villager: accentTint.sage,
    seer: accentTint.slateBlue,
    witch: accentTint.plum,
    hunter: accentTint.gold,
  };

  return {
    ...palette,
    accentTint,
    roles,
    roleTint,
  };
}

/**
 * Builds an adaptive `system` theme from the host terminal's OSC palette.
 * - Uses `"transparent"` for the canvas gutter so terminal background / opacity shines through.
 * - Derives clear stepped tonal blocks by blending terminal bg + fg so regions separate without borders.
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
    const panel = mixHex(bgHex, fgHex, 0.065);
    return withRoles({
      id: "system",
      name: "System",
      bg: {
        canvas: "transparent",
        panel,
        surface: mixHex(bgHex, fgHex, 0.12),
        elevated: mixHex(bgHex, fgHex, 0.19),
        thoughtTint: mixHex(bgHex, fgHex, 0.035),
        nightTint: parseHexRgb(slateBlue) ? mixHex(panel, slateBlue, 0.16) : mixHex(bgHex, fgHex, 0.1),
        dayTint: parseHexRgb(gold) ? mixHex(panel, gold, 0.15) : mixHex(bgHex, fgHex, 0.1),
        wolfTint: parseHexRgb(crimson) ? mixHex(panel, crimson, 0.15) : mixHex(bgHex, fgHex, 0.1),
        lastWordsTint: parseHexRgb(plum) ? mixHex(panel, plum, 0.15) : mixHex(bgHex, fgHex, 0.1),
        pkTint: parseHexRgb(amber) ? mixHex(panel, amber, 0.15) : mixHex(bgHex, fgHex, 0.1),
        errorTint: parseHexRgb(crimson) ? mixHex(panel, crimson, 0.2) : mixHex(bgHex, fgHex, 0.12),
        successTint: parseHexRgb(sage) ? mixHex(panel, sage, 0.16) : mixHex(bgHex, fgHex, 0.1),
      },
      border: {
        subtle: mixHex(bgHex, fgHex, 0.16),
        strong: mixHex(bgHex, fgHex, 0.28),
        focus: gold,
      },
      ink: {
        primary: fgHex,
        secondary: mixHex(fgHex, bgHex, 0.22),
        muted: mixHex(fgHex, bgHex, 0.45),
        faint: mixHex(fgHex, bgHex, 0.62),
        inverse: bgHex,
        wolfBody: parseHexRgb(crimson) ? mixHex(fgHex, crimson, 0.16) : fgHex,
        lastWordsBody: parseHexRgb(plum) ? mixHex(fgHex, plum, 0.14) : fgHex,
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

  // Fallback when terminal does not reply to OSC 10/11 queries: transparent canvas + ANSI blocks
  return withRoles({
    id: "system",
    name: "System",
    bg: {
      canvas: "transparent",
      panel: "black",
      surface: "brightBlack",
      elevated: "brightBlack",
      thoughtTint: "black",
      nightTint: "black",
      dayTint: "black",
      wolfTint: "black",
      lastWordsTint: "black",
      pkTint: "black",
      errorTint: "black",
      successTint: "black",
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
      canvas: "#0B0D12",
      panel: "#141821",
      surface: "#1D2230",
      elevated: "#283044",
      thoughtTint: "#10131B",
      nightTint: "#151D30",
      dayTint: "#252016",
      wolfTint: "#26171E",
      lastWordsTint: "#20192D",
      pkTint: "#261E16",
      errorTint: "#2D161C",
      successTint: "#16251C",
    },
    border: {
      subtle: "#252B3B",
      strong: "#374056",
      focus: "#D9A95B",
    },
    ink: {
      primary: "#EAE7DF",
      secondary: "#A5AAB8",
      muted: "#6B7284",
      faint: "#474E5E",
      inverse: "#0B0D12",
      wolfBody: "#F0CFD3",
      lastWordsBody: "#E2DCF0",
    },
    accent: {
      gold: "#D9A95B",
      crimson: "#E06C78",
      sage: "#84BF8E",
      slateBlue: "#7CA8DE",
      plum: "#B195DE",
      amber: "#E09158",
    },
  }),

  "catppuccin-mocha": withRoles({
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    bg: {
      canvas: "#11111B", // Crust
      panel: "#181825", // Mantle
      surface: "#232436", // Lifted Base
      elevated: "#313244", // Surface0
      thoughtTint: "#141420",
      nightTint: "#1A2138",
      dayTint: "#29241D",
      wolfTint: "#2C1C28",
      lastWordsTint: "#251E34",
      pkTint: "#2B211E",
      errorTint: "#321A26",
      successTint: "#1A2A24",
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
      surface: "#2A2D42", // Lifted Base
      elevated: "#363A4F", // Surface0
      thoughtTint: "#1B1C2B",
      nightTint: "#202840",
      dayTint: "#2E2A22",
      wolfTint: "#33222E",
      lastWordsTint: "#2B243D",
      pkTint: "#322723",
      errorTint: "#38202B",
      successTint: "#21302A",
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
      surface: "#35394D", // Lifted Base
      elevated: "#414559", // Surface0
      thoughtTint: "#262938",
      nightTint: "#2C344D",
      dayTint: "#38342C",
      wolfTint: "#3D2D39",
      lastWordsTint: "#353048",
      pkTint: "#3D322E",
      errorTint: "#422A35",
      successTint: "#2C3B34",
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
      canvas: "#13141C",
      panel: "#1A1B26",
      surface: "#23273B",
      elevated: "#2E3450",
      thoughtTint: "#161822",
      nightTint: "#1A223B",
      dayTint: "#2B241A",
      wolfTint: "#2D1C28",
      lastWordsTint: "#242038",
      pkTint: "#2D231B",
      errorTint: "#341B25",
      successTint: "#1D2B22",
    },
    border: {
      subtle: "#292E42",
      strong: "#3B4261",
      focus: "#7AA2F7",
    },
    ink: {
      primary: "#C0CAF5",
      secondary: "#A9B1D6",
      muted: "#6570A0",
      faint: "#4A5275",
      inverse: "#13141C",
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
      canvas: "#191B1C",
      panel: "#252423",
      surface: "#32302F",
      elevated: "#423D3A",
      thoughtTint: "#1F1F1E",
      nightTint: "#222B2B",
      dayTint: "#332C1E",
      wolfTint: "#36211F",
      lastWordsTint: "#31242B",
      pkTint: "#36271C",
      errorTint: "#3D1F1D",
      successTint: "#282E1E",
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
      inverse: "#191B1C",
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
      canvas: "#15131F",
      panel: "#1F1D2E",
      surface: "#29263D",
      elevated: "#373352",
      thoughtTint: "#1A1827",
      nightTint: "#1D243A",
      dayTint: "#2E2726",
      wolfTint: "#321F2F",
      lastWordsTint: "#2A2240",
      pkTint: "#312529",
      errorTint: "#381D2B",
      successTint: "#1E2B32",
    },
    border: {
      subtle: "#2A273F",
      strong: "#403D52",
      focus: "#EBBCBA",
    },
    ink: {
      primary: "#E0DEF4",
      secondary: "#9B96B6",
      muted: "#746F8F",
      faint: "#55516E",
      inverse: "#15131F",
      wolfBody: "#F2C6D2",
      lastWordsBody: "#DFD7F4",
    },
    accent: {
      gold: "#F6C177",
      crimson: "#EB6F92",
      sage: "#9CCFD8",
      slateBlue: "#569FBA",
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
  prev: "◂",
  bar: "▌",
  rail: "▍",
  square: "▪",
  squareOpen: "▫",
  swatch: "■",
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
