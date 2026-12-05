import type {
  KeyEvent,
  MouseEvent,
  ScrollAcceleration,
  ScrollBoxRenderable,
} from "@opentui/core";
import { useRef, useState, type ReactNode } from "react";
import {
  MAX_CHAT_INPUT_HEIGHT,
  MAX_SIDEBAR_SPLIT_PERCENT,
  MAX_SIDEBAR_WIDTH,
  MIN_CHAT_INPUT_HEIGHT,
  MIN_FEED_HEIGHT,
  MIN_SIDEBAR_SPLIT_PERCENT,
  MIN_SIDEBAR_WIDTH,
  type SidebarPosition,
} from "../config.ts";
import { GLYPH, useTheme } from "../theme.ts";

export const MIN_MAIN_PANE_WIDTH = 30;
export const MIN_SIDEBAR_PANE_HEIGHT = 5;

/**
 * Clamp sidebar width to configured bounds while preserving space for the main pane.
 */
export function clampSidebarWidth(
  desiredWidth: number,
  stageInnerWidth: number,
): number {
  const safeStage = Math.max(20, Math.round(stageInnerWidth));
  if (safeStage < MIN_SIDEBAR_WIDTH + MIN_MAIN_PANE_WIDTH + 1) {
    const tightMax = Math.max(16, Math.floor(safeStage * 0.45));
    return Math.max(16, Math.min(tightMax, Math.round(desiredWidth)));
  }
  const maxByStage = safeStage - MIN_MAIN_PANE_WIDTH - 1;
  const maxWidth = Math.min(MAX_SIDEBAR_WIDTH, maxByStage);
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxWidth, Math.round(desiredWidth)));
}

/**
 * Computes next sidebar width from a vertical drag delta, flipping direction when sidebar is on the right.
 */
export function computeVerticalDragWidth(
  startWidth: number,
  deltaX: number,
  sidebarPosition: SidebarPosition,
  stageInnerWidth: number,
): number {
  const signedDelta = sidebarPosition === "left" ? deltaX : -deltaX;
  return clampSidebarWidth(startWidth + signedDelta, stageInnerWidth);
}

/**
 * Splits sidebar inner height between SeatList (top) and InspectorPanel (bottom),
 * reserving 1 row for the horizontal drag handle between them.
 */
export function computeSidebarPaneHeights(
  sidebarInnerHeight: number,
  splitPercent: number,
): { seatHeight: number; inspectorHeight: number } {
  const usable = Math.max(2, Math.round(sidebarInnerHeight) - 1);
  const minPane = Math.min(MIN_SIDEBAR_PANE_HEIGHT, Math.floor(usable / 2));
  const clampedPercent = Math.max(
    MIN_SIDEBAR_SPLIT_PERCENT,
    Math.min(MAX_SIDEBAR_SPLIT_PERCENT, Math.round(splitPercent)),
  );
  const seatHeight = Math.max(
    minPane,
    Math.min(usable - minPane, Math.round((usable * clampedPercent) / 100)),
  );
  const inspectorHeight = Math.max(minPane, usable - seatHeight);
  return { seatHeight, inspectorHeight };
}

/**
 * Converts a dragged SeatList row height back to a persisted sidebar split percentage.
 */
export function computeSidebarSplitPercentFromHeight(
  seatHeight: number,
  sidebarInnerHeight: number,
): number {
  const usable = Math.max(2, Math.round(sidebarInnerHeight) - 1);
  const minPane = Math.min(MIN_SIDEBAR_PANE_HEIGHT, Math.floor(usable / 2));
  const clampedSeat = Math.max(minPane, Math.min(usable - minPane, Math.round(seatHeight)));
  const percent = Math.round((clampedSeat / usable) * 100);
  return Math.max(
    MIN_SIDEBAR_SPLIT_PERCENT,
    Math.min(MAX_SIDEBAR_SPLIT_PERCENT, percent),
  );
}

/**
 * Clamps human chat input area height so the feed above remains readable.
 */
export function clampChatInputHeight(
  desiredHeight: number,
  mainInnerHeight: number,
): number {
  const maxByStage = Math.max(
    MIN_CHAT_INPUT_HEIGHT,
    Math.round(mainInnerHeight) - 11,
  );
  const maxHeight = Math.min(MAX_CHAT_INPUT_HEIGHT, maxByStage);
  return Math.max(
    MIN_CHAT_INPUT_HEIGHT,
    Math.min(maxHeight, Math.round(desiredHeight)),
  );
}

/**
 * Clamps explicit EventFeed height. Returns 0 ("auto", fill remaining height)
 * when desired height is <= 0 or dragged close to the full available height.
 */
export function clampFeedHeight(
  desiredHeight: number,
  maxAvailableHeight: number,
): number {
  const rounded = Math.round(desiredHeight);
  if (rounded <= 0) return 0;
  const safeMax = Math.max(MIN_FEED_HEIGHT, Math.round(maxAvailableHeight));
  if (rounded >= safeMax - 1) return 0;
  return Math.max(MIN_FEED_HEIGHT, Math.min(safeMax - 2, rounded));
}

/**
 * Fixed-step mouse wheel scroll acceleration returning an exact line count per wheel notch.
 */
export function createFixedScrollAccel(lines: number): ScrollAcceleration {
  const step = Math.max(1, Math.round(lines));
  return {
    tick: () => step,
    reset: () => {},
  };
}

/**
 * Overrides ScrollBox's default 1/5-viewport keyboard step so ↑/↓/j/k scroll by `scrollLines` rows.
 */
export function handleScrollBoxKeyDown(
  key: KeyEvent,
  scrollBox: ScrollBoxRenderable | null,
  scrollLines: number,
): void {
  if (!scrollBox) return;
  const step = Math.max(1, Math.round(scrollLines));
  if (key.name === "up" || key.name === "k") {
    key.preventDefault();
    scrollBox.scrollBy(-step, "absolute");
  } else if (key.name === "down" || key.name === "j") {
    key.preventDefault();
    scrollBox.scrollBy(step, "absolute");
  }
}

export interface ResizeHandleProps {
  orientation: "vertical" | "horizontal";
  dragLabel?: string;
  onDragStart?: (pos: { x: number; y: number }) => void;
  onDragMove: (
    pos: { x: number; y: number },
    delta: { dx: number; dy: number },
  ) => void;
  onDragEnd?: (
    pos: { x: number; y: number },
    delta: { dx: number; dy: number },
  ) => void;
}

/**
 * Borderless tonal drag splitter sitting in the 1-cell canvas gutter between panes.
 * Captures left-button mouse drags cleanly without starting text selection.
 */
export function ResizeHandle({
  orientation,
  dragLabel,
  onDragStart,
  onDragMove,
  onDragEnd,
}: ResizeHandleProps) {
  const { theme } = useTheme();
  const [dragging, setDragging] = useState(false);
  const originRef = useRef<{ x: number; y: number } | null>(null);

  const handleMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = { x: event.x, y: event.y };
    originRef.current = origin;
    setDragging(true);
    onDragStart?.(origin);
  };

  const handleMouseDrag = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    let origin = originRef.current;
    if (!origin) {
      origin = { x: event.x, y: event.y };
      originRef.current = origin;
      setDragging(true);
      onDragStart?.(origin);
    }
    onDragMove(
      { x: event.x, y: event.y },
      { dx: event.x - origin.x, dy: event.y - origin.y },
    );
  };

  const finalizeDrag = (event: MouseEvent) => {
    const origin = originRef.current;
    if (!origin) return;
    event.preventDefault();
    event.stopPropagation();
    originRef.current = null;
    setDragging(false);
    onDragEnd?.(
      { x: event.x, y: event.y },
      { dx: event.x - origin.x, dy: event.y - origin.y },
    );
  };

  if (orientation === "vertical") {
    return (
      <box
        width={1}
        height="100%"
        flexShrink={0}
        flexDirection="column"
        justifyContent="center"
        alignItems="center"
        backgroundColor={dragging ? theme.accentTint.gold : theme.bg.canvas}
        onMouseDown={handleMouseDown}
        onMouseDrag={handleMouseDrag}
        onMouseDragEnd={finalizeDrag}
        onMouseUp={finalizeDrag}
      >
        <text selectable={false} fg={dragging ? theme.border.focus : theme.ink.faint}>
          {dragging ? "┃" : "⋮"}
        </text>
      </box>
    );
  }

  return (
    <box
      width="100%"
      height={1}
      flexShrink={0}
      flexDirection="row"
      justifyContent="center"
      alignItems="center"
      backgroundColor={dragging ? theme.accentTint.gold : theme.bg.canvas}
      onMouseDown={handleMouseDown}
      onMouseDrag={handleMouseDrag}
      onMouseDragEnd={finalizeDrag}
      onMouseUp={finalizeDrag}
    >
      <text selectable={false} fg={dragging ? theme.border.focus : theme.ink.faint}>
        {dragging && dragLabel
          ? `━━ ${dragLabel} ━━`
          : dragging
            ? "━━━━━━━━━━"
            : "···"}
      </text>
    </box>
  );
}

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
