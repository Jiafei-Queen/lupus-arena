import type { ReactNode } from "react";
import { GLYPH, useTheme } from "../theme.ts";

/**
 * Borderless tonal header strip capping a floating panel card.
 * Focus state shifts the surface lift (`surface` → `elevated`) and lights up the left block anchor.
 */
export function PaneHeader({
  title,
  focused,
  right,
  accentColor,
}: {
  title: string;
  focused?: boolean;
  right?: ReactNode;
  accentColor?: string;
}) {
  const { theme } = useTheme();
  const barColor = focused
    ? accentColor ?? theme.border.focus
    : theme.ink.faint;

  return (
    <box
      flexShrink={0}
      height={1}
      backgroundColor={focused ? theme.bg.elevated : theme.bg.surface}
      paddingRight={1}
      flexDirection="row"
      justifyContent="space-between"
      alignItems="center"
    >
      <text>
        <span fg={barColor}>{`${GLYPH.bar} `}</span>
        <span fg={focused ? theme.ink.primary : theme.ink.secondary}>
          <strong>{title}</strong>
        </span>
      </text>
      {right ? <box flexShrink={0}>{right}</box> : null}
    </box>
  );
}

export interface KeyHintItem {
  key: string;
  label: string;
}

/**
 * Borderless tonal footer strip with tactile keycap blocks (`[ Key ] label`).
 */
export function KeycapFooter({
  items,
  right,
}: {
  items: KeyHintItem[];
  right?: ReactNode;
}) {
  const { theme } = useTheme();

  return (
    <box
      flexShrink={0}
      height={1}
      backgroundColor={theme.bg.panel}
      paddingLeft={1}
      paddingRight={2}
      flexDirection="row"
      justifyContent="space-between"
      alignItems="center"
    >
      <text>
        {items.map((item, idx) => (
          <span key={item.key}>
            <span bg={theme.bg.elevated} fg={theme.ink.primary}>
              {` ${item.key} `}
            </span>
            <span fg={theme.ink.muted}>
              {idx < items.length - 1 ? ` ${item.label}  ` : ` ${item.label}`}
            </span>
          </span>
        ))}
      </text>
      {right ? <box flexShrink={0}>{right}</box> : null}
    </box>
  );
}
