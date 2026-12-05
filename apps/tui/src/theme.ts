import type { GameEvent, Phase, PublicPhase, Role } from "@lupus/protocol";
import type { BorderCharacters, TerminalColors } from "@opentui/core";
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

export type PhaseTone = "neutral" | "night" | "day";
export type DayNightThemeMode = "contrast" | "subtle" | "off";

export const DAY_NIGHT_THEME_MODES: DayNightThemeMode[] = [
  "contrast",
  "subtle",
  "off",
];

export const DEFAULT_DAY_NIGHT_THEME: DayNightThemeMode = "contrast";

export const DAY_NIGHT_THEME_LABELS: Record<DayNightThemeMode, string> = {
  contrast: "浅昼深夜",
  subtle: "柔和明暗",
  off: "关闭",
};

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

export function getRelativeLuminance(hex: string): number | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  const linear = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function getContrastRatio(hexA: string, hexB: string): number | null {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  if (lumA === null || lumB === null) return null;
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function adjustAccentForSurface(
  color: string,
  surfaceHex: string,
  targetHex: string,
  fallbackHex: string,
  minContrast = 4.2,
): string {
  if (!parseHexRgb(color) || !parseHexRgb(surfaceHex)) return fallbackHex;
  const baseContrast = getContrastRatio(color, surfaceHex) ?? 0;
  if (baseContrast >= minContrast) return color;
  let candidate = color;
  for (let step = 1; step <= 10; step++) {
    candidate = mixHex(color, targetHex, step * 0.09);
    if ((getContrastRatio(candidate, surfaceHex) ?? 0) >= minContrast) {
      return candidate;
    }
  }
  return fallbackHex;
}

type RawThemePalette = Omit<ThemePalette, "roles" | "roleTint" | "accentTint">;

function withRoles(palette: RawThemePalette, tintWeight = 0.2): ThemePalette {
  const tintBase = parseHexRgb(palette.bg.panel)
    ? palette.bg.panel
    : palette.bg.surface;
  const fallbackPillBg = palette.bg.elevated;
  const strongWeight = Math.min(0.3, tintWeight + 0.02);

  const accentTint = {
    gold: softTint(tintBase, palette.accent.gold, fallbackPillBg, tintWeight),
    crimson: softTint(tintBase, palette.accent.crimson, fallbackPillBg, strongWeight),
    sage: softTint(tintBase, palette.accent.sage, fallbackPillBg, tintWeight),
    slateBlue: softTint(tintBase, palette.accent.slateBlue, fallbackPillBg, strongWeight),
    plum: softTint(tintBase, palette.accent.plum, fallbackPillBg, strongWeight),
    amber: softTint(tintBase, palette.accent.amber, fallbackPillBg, tintWeight),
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

/**
 * Handcrafted low-glare daylight palettes paired with each built-in theme
 * for `dayNightMode === "contrast"` during Dawn / Day phases.
 */
export const DAY_THEMES: Record<Exclude<ThemeId, "system">, ThemePalette> = {
  lupus: withRoles(
    {
      id: "lupus",
      name: "Lupus Obsidian",
      bg: {
        canvas: "#DBD5C8",
        panel: "#F1EDE4",
        surface: "#E6E0D3",
        elevated: "#D6CEBE",
        thoughtTint: "#EAE4D8",
        nightTint: "#DCE3F0",
        dayTint: "#F2E5C6",
        wolfTint: "#F1DCDE",
        lastWordsTint: "#E7DFF2",
        pkTint: "#F2E2D0",
        errorTint: "#F3D5D8",
        successTint: "#D8EBD9",
      },
      border: {
        subtle: "#CEC6B6",
        strong: "#ACA290",
        focus: "#9E6914",
      },
      ink: {
        primary: "#22252E",
        secondary: "#4A5060",
        muted: "#6E7485",
        faint: "#949AA8",
        inverse: "#FAF7F2",
        wolfBody: "#5E1E28",
        lastWordsBody: "#3C2559",
      },
      accent: {
        gold: "#9E6914",
        crimson: "#BA3546",
        sage: "#2E7843",
        slateBlue: "#2F63A8",
        plum: "#6F46AD",
        amber: "#B85A17",
      },
    },
    0.15,
  ),

  "catppuccin-mocha": withRoles(
    {
      id: "catppuccin-mocha",
      name: "Catppuccin Mocha",
      bg: {
        canvas: "#DCE0E8", // Latte Crust
        panel: "#EFF1F5", // Latte Base
        surface: "#E6E9EF", // Latte Mantle
        elevated: "#CCD0DA", // Latte Surface0
        thoughtTint: "#E9ECF2",
        nightTint: "#DCE4F7",
        dayTint: "#F4E8CE",
        wolfTint: "#F4DCE2",
        lastWordsTint: "#EAE0F7",
        pkTint: "#F6E3D5",
        errorTint: "#F5D6DE",
        successTint: "#DCF0DB",
      },
      border: {
        subtle: "#CCD0DA",
        strong: "#ACB0BE",
        focus: "#8839EF",
      },
      ink: {
        primary: "#383B52",
        secondary: "#5C5F77",
        muted: "#7C7F93",
        faint: "#9CA0B0",
        inverse: "#EFF1F5",
        wolfBody: "#6E1930",
        lastWordsBody: "#442073",
      },
      accent: {
        gold: "#A8690D",
        crimson: "#D20F39",
        sage: "#328522",
        slateBlue: "#1E66F5",
        plum: "#8839EF",
        amber: "#C7500A",
      },
    },
    0.15,
  ),

  "catppuccin-macchiato": withRoles(
    {
      id: "catppuccin-macchiato",
      name: "Catppuccin Macchiato",
      bg: {
        canvas: "#DFDFE8",
        panel: "#F1F0F5",
        surface: "#E7E7EE",
        elevated: "#D0D1DC",
        thoughtTint: "#EBEBF1",
        nightTint: "#DFE5F6",
        dayTint: "#F4E9D2",
        wolfTint: "#F3DDE2",
        lastWordsTint: "#EBE1F6",
        pkTint: "#F5E4D8",
        errorTint: "#F4D7DE",
        successTint: "#DFEFDC",
      },
      border: {
        subtle: "#CFD1DC",
        strong: "#AEB1C2",
        focus: "#7F42D6",
      },
      ink: {
        primary: "#3B3E54",
        secondary: "#5E627A",
        muted: "#7D8198",
        faint: "#9EA2B6",
        inverse: "#F4F3F7",
        wolfBody: "#6B2135",
        lastWordsBody: "#452670",
      },
      accent: {
        gold: "#A46918",
        crimson: "#C72A47",
        sage: "#3B8230",
        slateBlue: "#2B62D6",
        plum: "#7F42D6",
        amber: "#C45722",
      },
    },
    0.15,
  ),

  "catppuccin-frappe": withRoles(
    {
      id: "catppuccin-frappe",
      name: "Catppuccin Frappé",
      bg: {
        canvas: "#D6DCE6",
        panel: "#EBF0F6",
        surface: "#E0E6F0",
        elevated: "#C7D0DF",
        thoughtTint: "#E5EBF3",
        nightTint: "#D8E3F6",
        dayTint: "#F0E7D2",
        wolfTint: "#F0DCE0",
        lastWordsTint: "#E6DFF5",
        pkTint: "#F1E3D8",
        errorTint: "#F1D5DC",
        successTint: "#D9EDE0",
      },
      border: {
        subtle: "#C5CEE0",
        strong: "#A4B0C7",
        focus: "#7B4CC7",
      },
      ink: {
        primary: "#353B52",
        secondary: "#59607A",
        muted: "#78809B",
        faint: "#98A0B8",
        inverse: "#F2F5FA",
        wolfBody: "#692434",
        lastWordsBody: "#422B6B",
      },
      accent: {
        gold: "#9C6B1E",
        crimson: "#BE3446",
        sage: "#3C7E35",
        slateBlue: "#2E60C4",
        plum: "#7B4CC7",
        amber: "#BD5A2C",
      },
    },
    0.15,
  ),

  "tokyo-night": withRoles(
    {
      id: "tokyo-night",
      name: "Tokyo Night",
      bg: {
        canvas: "#CFD2DC",
        panel: "#E6E8F0",
        surface: "#DCDFE9",
        elevated: "#C7CBD9",
        thoughtTint: "#E0E3EC",
        nightTint: "#D4DEF5",
        dayTint: "#EFE4CE",
        wolfTint: "#F0D8E0",
        lastWordsTint: "#E4DCF5",
        pkTint: "#F1E0D2",
        errorTint: "#F2D2DC",
        successTint: "#D7EAD8",
      },
      border: {
        subtle: "#C5C9D8",
        strong: "#A1A8C0",
        focus: "#2E5EC9",
      },
      ink: {
        primary: "#29304C",
        secondary: "#4C5578",
        muted: "#6E779A",
        faint: "#9199B6",
        inverse: "#F2F4FA",
        wolfBody: "#6E1E36",
        lastWordsBody: "#3E2470",
      },
      accent: {
        gold: "#8F5E15",
        crimson: "#C43352",
        sage: "#387038",
        slateBlue: "#2E5EC9",
        plum: "#7847BD",
        amber: "#B15C00",
      },
    },
    0.15,
  ),

  "gruvbox-dark": withRoles(
    {
      id: "gruvbox-dark",
      name: "Gruvbox Dark",
      bg: {
        canvas: "#DFD1A6",
        panel: "#F2E5BC",
        surface: "#EBDBB2",
        elevated: "#D5C4A1",
        thoughtTint: "#EEDFAF",
        nightTint: "#DCE5DE",
        dayTint: "#F5E2AC",
        wolfTint: "#F3D4C8",
        lastWordsTint: "#EED7DF",
        pkTint: "#F4DAC0",
        errorTint: "#F2CEC4",
        successTint: "#E3E8BA",
      },
      border: {
        subtle: "#D5C4A1",
        strong: "#B5A584",
        focus: "#9D6B06",
      },
      ink: {
        primary: "#3C3836",
        secondary: "#504945",
        muted: "#7C6F64",
        faint: "#A89984",
        inverse: "#FBF1C7",
        wolfBody: "#6E1B12",
        lastWordsBody: "#592244",
      },
      accent: {
        gold: "#9D6B06",
        crimson: "#B82214",
        sage: "#686C0A",
        slateBlue: "#076678",
        plum: "#8F3F71",
        amber: "#AF3A03",
      },
    },
    0.15,
  ),

  "rose-pine": withRoles(
    {
      id: "rose-pine",
      name: "Rosé Pine",
      bg: {
        canvas: "#EAE0D6",
        panel: "#FAF4ED",
        surface: "#F2E9E1",
        elevated: "#DFDAD9",
        thoughtTint: "#F5EDE5",
        nightTint: "#E2EAF2",
        dayTint: "#F7E9D6",
        wolfTint: "#F5DDE5",
        lastWordsTint: "#ECE2F5",
        pkTint: "#F6E2DF",
        errorTint: "#F6D6E1",
        successTint: "#DFEEF0",
      },
      border: {
        subtle: "#DFDAD9",
        strong: "#BDB6C8",
        focus: "#B43F63",
      },
      ink: {
        primary: "#4A4468",
        secondary: "#6A6487",
        muted: "#857FA0",
        faint: "#A8A3BD",
        inverse: "#FFFBF7",
        wolfBody: "#6E213C",
        lastWordsBody: "#4A2D6B",
      },
      accent: {
        gold: "#A86919",
        crimson: "#B43F63",
        sage: "#286983",
        slateBlue: "#3A6A8C",
        plum: "#7E569E",
        amber: "#B05654",
      },
    },
    0.15,
  ),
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

const DAY_NIGHT_MODE_ALIASES: Record<string, DayNightThemeMode> = {
  contrast: "contrast",
  light: "contrast",
  "light-dark": "contrast",
  auto: "contrast",
  on: "contrast",
  subtle: "subtle",
  soft: "subtle",
  tint: "subtle",
  off: "off",
  none: "off",
  static: "off",
  disabled: "off",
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

export function resolveDayNightThemeMode(raw?: string | null): DayNightThemeMode {
  if (!raw) return DEFAULT_DAY_NIGHT_THEME;
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return DAY_NIGHT_MODE_ALIASES[normalized] ?? DEFAULT_DAY_NIGHT_THEME;
}

export function nextDayNightThemeMode(
  current: DayNightThemeMode,
  dir: -1 | 1 = 1,
): DayNightThemeMode {
  const idx = DAY_NIGHT_THEME_MODES.indexOf(current);
  const safeIdx = idx >= 0 ? idx : 0;
  return DAY_NIGHT_THEME_MODES[
    (safeIdx + dir + DAY_NIGHT_THEME_MODES.length) % DAY_NIGHT_THEME_MODES.length
  ]!;
}

/**
 * Classifies a game phase (and optional latest event type for Replay scrubbing)
 * into `"night"`, `"day"`, or `"neutral"` (Lobby / Setup / GameOver).
 */
export function resolvePhaseTone(
  phase?: Phase | PublicPhase | null,
  eventType?: GameEvent["type"],
): PhaseTone {
  if (eventType === "game_over") return "neutral";
  if (eventType === "dawn_announced") return "day";
  if (eventType === "night_started") return "night";
  if (!phase || phase === "Setup" || phase === "GameOver") return "neutral";
  if (phase.startsWith("Night")) return "night";
  return "day";
}

function mixIfHex(color: string, target: string, weight: number): string {
  return parseHexRgb(color) ? mixHex(color, target, weight) : color;
}

function deriveNightTheme(
  base: ThemePalette,
  mode: "contrast" | "subtle",
): ThemePalette {
  const midnight = "#050814";
  const isSubtle = mode === "subtle";
  const panelLum = getRelativeLuminance(base.bg.panel);
  const isLightBase = panelLum !== null && panelLum > 0.45;

  if (isLightBase && isSubtle) {
    // Keep light terminal polarity in subtle mode, just deepen & cool slightly
    const dusk = "#1D243B";
    return withRoles(
      {
        id: base.id,
        name: base.name,
        bg: {
          canvas: mixIfHex(base.bg.canvas, dusk, 0.14),
          panel: mixIfHex(base.bg.panel, dusk, 0.14),
          surface: mixIfHex(base.bg.surface, dusk, 0.15),
          elevated: mixIfHex(base.bg.elevated, dusk, 0.16),
          thoughtTint: mixIfHex(base.bg.thoughtTint, dusk, 0.15),
          nightTint: mixIfHex(base.bg.nightTint, dusk, 0.12),
          dayTint: mixIfHex(base.bg.dayTint, dusk, 0.12),
          wolfTint: mixIfHex(base.bg.wolfTint, dusk, 0.12),
          lastWordsTint: mixIfHex(base.bg.lastWordsTint, dusk, 0.12),
          pkTint: mixIfHex(base.bg.pkTint, dusk, 0.12),
          errorTint: mixIfHex(base.bg.errorTint, dusk, 0.12),
          successTint: mixIfHex(base.bg.successTint, dusk, 0.12),
        },
        border: {
          subtle: mixIfHex(base.border.subtle, dusk, 0.14),
          strong: mixIfHex(base.border.strong, dusk, 0.14),
          focus: base.accent.slateBlue,
        },
        ink: base.ink,
        accent: base.accent,
      },
      0.16,
    );
  }

  const canvasW = isSubtle ? 0.34 : 0.22;
  const panelW = isSubtle ? 0.28 : 0.16;
  const surfaceW = isSubtle ? 0.22 : 0.12;
  const elevatedW = isSubtle ? 0.18 : 0.1;
  const tintW = isSubtle ? 0.2 : 0.12;

  return withRoles({
    id: base.id,
    name: base.name,
    bg: {
      canvas: mixIfHex(base.bg.canvas, midnight, canvasW),
      panel: mixIfHex(base.bg.panel, midnight, panelW),
      surface: mixIfHex(base.bg.surface, midnight, surfaceW),
      elevated: mixIfHex(base.bg.elevated, midnight, elevatedW),
      thoughtTint: mixIfHex(base.bg.thoughtTint, midnight, panelW),
      nightTint: mixIfHex(base.bg.nightTint, midnight, tintW),
      dayTint: mixIfHex(base.bg.dayTint, midnight, tintW),
      wolfTint: mixIfHex(base.bg.wolfTint, midnight, tintW),
      lastWordsTint: mixIfHex(base.bg.lastWordsTint, midnight, tintW),
      pkTint: mixIfHex(base.bg.pkTint, midnight, tintW),
      errorTint: mixIfHex(base.bg.errorTint, midnight, tintW),
      successTint: mixIfHex(base.bg.successTint, midnight, tintW),
    },
    border: {
      subtle: mixIfHex(base.border.subtle, midnight, 0.2),
      strong: mixIfHex(base.border.strong, midnight, 0.15),
      focus: base.accent.slateBlue,
    },
    ink: base.ink,
    accent: base.accent,
  });
}

function deriveSubtleDayTheme(base: ThemePalette): ThemePalette {
  const warmSun = "#F7EAD0";
  const panelLum = getRelativeLuminance(base.bg.panel);
  const isLightBase = panelLum !== null && panelLum > 0.45;

  if (isLightBase) {
    const brightSun = "#FFFBF0";
    return withRoles(
      {
        id: base.id,
        name: base.name,
        bg: {
          canvas: mixIfHex(base.bg.canvas, brightSun, 0.16),
          panel: mixIfHex(base.bg.panel, brightSun, 0.18),
          surface: mixIfHex(base.bg.surface, brightSun, 0.16),
          elevated: mixIfHex(base.bg.elevated, brightSun, 0.14),
          thoughtTint: mixIfHex(base.bg.thoughtTint, brightSun, 0.16),
          nightTint: mixIfHex(base.bg.nightTint, brightSun, 0.12),
          dayTint: mixIfHex(base.bg.dayTint, brightSun, 0.14),
          wolfTint: mixIfHex(base.bg.wolfTint, brightSun, 0.1),
          lastWordsTint: mixIfHex(base.bg.lastWordsTint, brightSun, 0.1),
          pkTint: mixIfHex(base.bg.pkTint, brightSun, 0.12),
          errorTint: mixIfHex(base.bg.errorTint, brightSun, 0.1),
          successTint: mixIfHex(base.bg.successTint, brightSun, 0.1),
        },
        border: {
          subtle: mixIfHex(base.border.subtle, brightSun, 0.14),
          strong: mixIfHex(base.border.strong, brightSun, 0.12),
          focus: base.accent.gold,
        },
        ink: base.ink,
        accent: base.accent,
      },
      0.16,
    );
  }

  // Dark base: noticeably warm-lift surfaces while keeping dark-mode eye comfort
  return withRoles({
    id: base.id,
    name: base.name,
    bg: {
      canvas: mixIfHex(base.bg.canvas, warmSun, 0.11),
      panel: mixIfHex(base.bg.panel, warmSun, 0.14),
      surface: mixIfHex(base.bg.surface, warmSun, 0.16),
      elevated: mixIfHex(base.bg.elevated, warmSun, 0.18),
      thoughtTint: mixIfHex(base.bg.thoughtTint, warmSun, 0.12),
      nightTint: mixIfHex(base.bg.nightTint, warmSun, 0.11),
      dayTint: mixIfHex(base.bg.dayTint, warmSun, 0.16),
      wolfTint: mixIfHex(base.bg.wolfTint, warmSun, 0.11),
      lastWordsTint: mixIfHex(base.bg.lastWordsTint, warmSun, 0.11),
      pkTint: mixIfHex(base.bg.pkTint, warmSun, 0.13),
      errorTint: mixIfHex(base.bg.errorTint, warmSun, 0.1),
      successTint: mixIfHex(base.bg.successTint, warmSun, 0.11),
    },
    border: {
      subtle: mixIfHex(base.border.subtle, warmSun, 0.14),
      strong: mixIfHex(base.border.strong, warmSun, 0.14),
      focus: base.accent.gold,
    },
    ink: base.ink,
    accent: base.accent,
  });
}

function buildSystemContrastTheme(
  terminal: TerminalColors | null | undefined,
  phaseTone: "day" | "night",
): ThemePalette {
  const base = buildSystemTheme(terminal);
  const bgHex = parseHexRgb(terminal?.defaultBackground)
    ? terminal!.defaultBackground!
    : null;
  const fgHex = parseHexRgb(terminal?.defaultForeground)
    ? terminal!.defaultForeground!
    : null;

  if (!bgHex || !fgHex) {
    // No OSC 10/11 palette: fall back to Lupus day/night palettes under System id
    const fallback =
      phaseTone === "day"
        ? DAY_THEMES.lupus
        : deriveNightTheme(THEMES.lupus, "contrast");
    return {
      ...fallback,
      id: "system",
      name: "System",
    };
  }

  const bgLum = getRelativeLuminance(bgHex) ?? 0;
  const isDarkTerminal = bgLum < 0.45;

  if (phaseTone === "day") {
    if (!isDarkTerminal) {
      // Terminal is already light: keep transparent canvas and warm daylight lift
      return deriveSubtleDayTheme(base);
    }
    // Terminal is dark: synthesize a cohesive warm daylight theme from terminal fg/bg + ANSI accents
    const panel = mixHex(fgHex, "#F4F0E8", 0.55);
    const canvas = mixHex(panel, bgHex, 0.11);
    const surface = mixHex(panel, bgHex, 0.06);
    const elevated = mixHex(panel, bgHex, 0.14);
    const thoughtTint = mixHex(panel, bgHex, 0.04);
    const inkPrimary = mixHex(bgHex, "#1F232C", 0.35);
    const inkInverse = mixHex(panel, "#FFFFFF", 0.45);
    const fallbackDay = DAY_THEMES.lupus;

    const gold = adjustAccentForSurface(
      base.accent.gold,
      panel,
      inkPrimary,
      fallbackDay.accent.gold,
    );
    const crimson = adjustAccentForSurface(
      base.accent.crimson,
      panel,
      inkPrimary,
      fallbackDay.accent.crimson,
    );
    const sage = adjustAccentForSurface(
      base.accent.sage,
      panel,
      inkPrimary,
      fallbackDay.accent.sage,
    );
    const slateBlue = adjustAccentForSurface(
      base.accent.slateBlue,
      panel,
      inkPrimary,
      fallbackDay.accent.slateBlue,
    );
    const plum = adjustAccentForSurface(
      base.accent.plum,
      panel,
      inkPrimary,
      fallbackDay.accent.plum,
    );
    const amber = adjustAccentForSurface(
      base.accent.amber,
      panel,
      inkPrimary,
      fallbackDay.accent.amber,
    );

    return withRoles(
      {
        id: "system",
        name: "System",
        bg: {
          canvas,
          panel,
          surface,
          elevated,
          thoughtTint,
          nightTint: mixHex(panel, slateBlue, 0.13),
          dayTint: mixHex(panel, gold, 0.16),
          wolfTint: mixHex(panel, crimson, 0.13),
          lastWordsTint: mixHex(panel, plum, 0.13),
          pkTint: mixHex(panel, amber, 0.14),
          errorTint: mixHex(panel, crimson, 0.18),
          successTint: mixHex(panel, sage, 0.14),
        },
        border: {
          subtle: mixHex(panel, inkPrimary, 0.16),
          strong: mixHex(panel, inkPrimary, 0.3),
          focus: gold,
        },
        ink: {
          primary: inkPrimary,
          secondary: mixHex(inkPrimary, panel, 0.22),
          muted: mixHex(inkPrimary, panel, 0.42),
          faint: mixHex(inkPrimary, panel, 0.6),
          inverse: inkInverse,
          wolfBody: mixHex(inkPrimary, crimson, 0.28),
          lastWordsBody: mixHex(inkPrimary, plum, 0.26),
        },
        accent: {
          gold,
          crimson,
          sage,
          slateBlue,
          plum,
          amber,
        },
      },
      0.15,
    );
  }

  // phaseTone === "night"
  if (isDarkTerminal) {
    // Terminal is already dark: keep transparent canvas and deepen cool-night panels
    return deriveNightTheme(base, "contrast");
  }

  // Terminal is light: synthesize a deep nocturnal palette from terminal fg/bg + ANSI accents
  const canvas = mixHex(fgHex, "#0B0E18", 0.65);
  const panel = mixHex(canvas, bgHex, 0.065);
  const surface = mixHex(canvas, bgHex, 0.12);
  const elevated = mixHex(canvas, bgHex, 0.19);
  const thoughtTint = mixHex(canvas, bgHex, 0.035);
  const inkPrimary = mixHex(bgHex, "#EAE8E2", 0.35);
  const fallbackNight = THEMES.lupus;

  const gold = adjustAccentForSurface(
    base.accent.gold,
    panel,
    inkPrimary,
    fallbackNight.accent.gold,
  );
  const crimson = adjustAccentForSurface(
    base.accent.crimson,
    panel,
    inkPrimary,
    fallbackNight.accent.crimson,
  );
  const sage = adjustAccentForSurface(
    base.accent.sage,
    panel,
    inkPrimary,
    fallbackNight.accent.sage,
  );
  const slateBlue = adjustAccentForSurface(
    base.accent.slateBlue,
    panel,
    inkPrimary,
    fallbackNight.accent.slateBlue,
  );
  const plum = adjustAccentForSurface(
    base.accent.plum,
    panel,
    inkPrimary,
    fallbackNight.accent.plum,
  );
  const amber = adjustAccentForSurface(
    base.accent.amber,
    panel,
    inkPrimary,
    fallbackNight.accent.amber,
  );

  return withRoles({
    id: "system",
    name: "System",
    bg: {
      canvas,
      panel,
      surface,
      elevated,
      thoughtTint,
      nightTint: mixHex(panel, slateBlue, 0.16),
      dayTint: mixHex(panel, gold, 0.15),
      wolfTint: mixHex(panel, crimson, 0.16),
      lastWordsTint: mixHex(panel, plum, 0.16),
      pkTint: mixHex(panel, amber, 0.15),
      errorTint: mixHex(panel, crimson, 0.2),
      successTint: mixHex(panel, sage, 0.16),
    },
    border: {
      subtle: mixHex(canvas, inkPrimary, 0.16),
      strong: mixHex(canvas, inkPrimary, 0.28),
      focus: slateBlue,
    },
    ink: {
      primary: inkPrimary,
      secondary: mixHex(inkPrimary, canvas, 0.24),
      muted: mixHex(inkPrimary, canvas, 0.46),
      faint: mixHex(inkPrimary, canvas, 0.62),
      inverse: canvas,
      wolfBody: mixHex(inkPrimary, crimson, 0.18),
      lastWordsBody: mixHex(inkPrimary, plum, 0.16),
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

/**
 * Resolves the active ThemePalette for a given themeId, game phase tone (day/night/neutral),
 * and dayNightMode (`"contrast"` | `"subtle"` | `"off"`).
 */
export function resolvePhaseTheme(
  themeId: ThemeId,
  phaseTone: PhaseTone,
  dayNightMode: DayNightThemeMode = DEFAULT_DAY_NIGHT_THEME,
  systemPalette?: TerminalColors | null,
): ThemePalette {
  const base =
    themeId === "system"
      ? buildSystemTheme(systemPalette)
      : THEMES[themeId] ?? DEFAULT_THEME;

  if (dayNightMode === "off" || phaseTone === "neutral") {
    return base;
  }

  if (dayNightMode === "subtle") {
    if (themeId === "system" && !parseHexRgb(base.bg.panel)) {
      // ANSI fallback has no hex colors to blend; apply subtle Lupus palettes
      const fallbackBase = { ...THEMES.lupus, id: "system" as const, name: "System" };
      return phaseTone === "day"
        ? deriveSubtleDayTheme(fallbackBase)
        : deriveNightTheme(fallbackBase, "subtle");
    }
    return phaseTone === "day"
      ? deriveSubtleDayTheme(base)
      : deriveNightTheme(base, "subtle");
  }

  // dayNightMode === "contrast"
  if (themeId === "system") {
    return buildSystemContrastTheme(systemPalette, phaseTone);
  }

  if (phaseTone === "day") {
    return DAY_THEMES[themeId] ?? DAY_THEMES.lupus;
  }

  return deriveNightTheme(base, "contrast");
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
  reload: "↻",
  thinking: "⋯",
} as const;

interface ThemeContextValue {
  theme: ThemePalette;
  baseTheme: ThemePalette;
  themeId: ThemeId;
  phaseTone: PhaseTone;
  dayNightMode: DayNightThemeMode;
  systemPalette?: TerminalColors | null;
  setThemeId: (id: ThemeId) => void;
  cycleTheme: (dir?: -1 | 1) => void;
  setDayNightMode: (mode: DayNightThemeMode) => void;
  cycleDayNightMode: (dir?: -1 | 1) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  baseTheme: DEFAULT_THEME,
  themeId: DEFAULT_THEME_ID,
  phaseTone: "neutral",
  dayNightMode: DEFAULT_DAY_NIGHT_THEME,
  systemPalette: null,
  setThemeId: () => {},
  cycleTheme: () => {},
  setDayNightMode: () => {},
  cycleDayNightMode: () => {},
});

export function ThemeProvider({
  themeId,
  onChangeTheme,
  dayNightMode = DEFAULT_DAY_NIGHT_THEME,
  onChangeDayNightMode,
  phaseTone = "neutral",
  systemPalette,
  children,
}: {
  themeId: ThemeId;
  onChangeTheme: (id: ThemeId) => void;
  dayNightMode?: DayNightThemeMode;
  onChangeDayNightMode?: (mode: DayNightThemeMode) => void;
  phaseTone?: PhaseTone;
  systemPalette?: TerminalColors | null;
  children: ReactNode;
}) {
  const baseTheme = useMemo(
    () =>
      themeId === "system"
        ? buildSystemTheme(systemPalette)
        : THEMES[themeId] ?? DEFAULT_THEME,
    [themeId, systemPalette],
  );
  const theme = useMemo(
    () => resolvePhaseTheme(baseTheme.id, phaseTone, dayNightMode, systemPalette),
    [baseTheme.id, phaseTone, dayNightMode, systemPalette],
  );
  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      baseTheme,
      themeId: baseTheme.id,
      phaseTone,
      dayNightMode,
      systemPalette,
      setThemeId: onChangeTheme,
      cycleTheme: (dir = 1) => onChangeTheme(nextThemeId(baseTheme.id, dir)),
      setDayNightMode: (mode) => onChangeDayNightMode?.(mode),
      cycleDayNightMode: (dir = 1) =>
        onChangeDayNightMode?.(nextDayNightThemeMode(dayNightMode, dir)),
    }),
    [
      theme,
      baseTheme,
      phaseTone,
      dayNightMode,
      systemPalette,
      onChangeTheme,
      onChangeDayNightMode,
    ],
  );

  return createElement(ThemeContext.Provider, { value }, children);
}

/**
 * Scoped theme override for screens with live Day/Night game phases (GameScreen & ReplayScreen).
 * Immediately shifts all descendant components' `useTheme().theme` with zero extra render frames.
 */
export function PhaseThemeProvider({
  phaseTone,
  children,
}: {
  phaseTone: PhaseTone;
  children: ReactNode;
}) {
  const parent = useContext(ThemeContext);
  const theme = useMemo(
    () =>
      resolvePhaseTheme(
        parent.themeId,
        phaseTone,
        parent.dayNightMode,
        parent.systemPalette,
      ),
    [parent.themeId, phaseTone, parent.dayNightMode, parent.systemPalette],
  );
  const value = useMemo<ThemeContextValue>(
    () => ({
      ...parent,
      theme,
      phaseTone,
    }),
    [parent, theme, phaseTone],
  );

  return createElement(ThemeContext.Provider, { value }, children);
}

export function usePhaseTheme(phaseTone: PhaseTone): ThemePalette {
  const ctx = useContext(ThemeContext);
  return useMemo(
    () =>
      resolvePhaseTheme(
        ctx.themeId,
        phaseTone,
        ctx.dayNightMode,
        ctx.systemPalette,
      ),
    [ctx.themeId, phaseTone, ctx.dayNightMode, ctx.systemPalette],
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
