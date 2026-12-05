import type { Action, SeatId, ToolName } from "@lupus/protocol";
import type { HumanPromptRequest } from "@lupus/runtime";
import type { KeyBinding, TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CHAT_INPUT_HEIGHT,
  MAX_CHAT_INPUT_HEIGHT,
  MIN_CHAT_INPUT_HEIGHT,
} from "../config.ts";
import { TOOL_LABELS } from "../format.ts";
import { GLYPH, THICK_RAIL_CHARS, useTheme } from "../theme.ts";

type SpeechTool = "day_speak" | "last_words" | "wolf_chat";

const CHAT_TEXTAREA_KEYBINDINGS: KeyBinding[] = [
  { name: "return", action: "submit" },
  { name: "kpenter", action: "submit" },
  { name: "return", shift: true, action: "newline" },
  { name: "return", meta: true, action: "newline" },
  { name: "kpenter", shift: true, action: "newline" },
];

function isSpeechTool(tool: ToolName | undefined): tool is SpeechTool {
  return tool === "day_speak" || tool === "last_words" || tool === "wolf_chat";
}

function defaultPassText(tool: SpeechTool): string {
  switch (tool) {
    case "day_speak":
      return "过。";
    case "last_words":
      return "暂无遗言。";
    case "wolf_chat":
      return "先不说了。";
  }
}

interface HumanActionBarProps {
  request: HumanPromptRequest;
  inputHeight?: number;
}

interface ActionOption {
  label: string;
  action: Action;
}

function buildOptions(request: HumanPromptRequest): ActionOption[] {
  const pending = request.view.pendingAction;
  if (!pending) return [];

  switch (pending.tool) {
    case "wolf_kill":
      return (pending.legalTargets ?? []).map((target) => ({
        label: `刀 ${target}号`,
        action: { tool: "wolf_kill", target },
      }));

    case "seer_check":
      return (pending.legalTargets ?? []).map((target) => ({
        label: `查验 ${target}号`,
        action: { tool: "seer_check", target },
      }));

    case "cast_vote": {
      const opts: ActionOption[] = (pending.legalTargets ?? []).map((target) => ({
        label: `投 ${target}号`,
        action: { tool: "cast_vote", target },
      }));
      if (pending.allowNullTarget) {
        opts.push({ label: "弃票", action: { tool: "cast_vote", target: null } });
      }
      return opts;
    }

    case "hunter_shoot": {
      const opts: ActionOption[] = (pending.legalTargets ?? []).map((target) => ({
        label: `枪杀 ${target}号`,
        action: { tool: "hunter_shoot", target },
      }));
      if (pending.allowNullTarget) {
        opts.push({
          label: "压枪不开",
          action: { tool: "hunter_shoot", target: null },
        });
      }
      return opts;
    }

    case "witch_act": {
      const opts: ActionOption[] = [];
      const w = pending.witchOptions;
      if (w?.canSave && w.saveTarget !== null) {
        opts.push({
          label: `救活 ${w.saveTarget}号`,
          action: { tool: "witch_act", decision: "save" },
        });
      }
      if (w?.canPoison) {
        for (const target of w.poisonTargets) {
          opts.push({
            label: `毒杀 ${target}号`,
            action: { tool: "witch_act", decision: "poison", target },
          });
        }
      }
      opts.push({
        label: "不用药",
        action: { tool: "witch_act", decision: "pass" },
      });
      return opts;
    }

    default:
      return [];
  }
}

export function HumanActionBar({
  request,
  inputHeight = DEFAULT_CHAT_INPUT_HEIGHT,
}: HumanActionBarProps) {
  const { theme } = useTheme();
  const pending = request.view.pendingAction;
  const speechTool = isSpeechTool(pending?.tool) ? pending.tool : null;
  const isTextTool = speechTool !== null;
  const spokenCount = pending?.turnMessageCount ?? 0;
  const maxTurnMessages = pending?.maxTurnMessages ?? 8;
  const clampedInputHeight = Math.max(
    MIN_CHAT_INPUT_HEIGHT,
    Math.min(MAX_CHAT_INPUT_HEIGHT, Math.round(inputHeight)),
  );

  const options = useMemo(() => buildOptions(request), [request]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const textareaRef = useRef<TextareaRenderable | null>(null);

  useEffect(() => {
    setSelectedIdx(0);
    setErrorMsg(null);
    textareaRef.current?.clear();
  }, [request]);

  const submitAction = useCallback(
    (action: Action): boolean => {
      const res = request.submit({ action });
      if (!res.ok) {
        setErrorMsg(res.error);
        return false;
      }
      setErrorMsg(null);
      textareaRef.current?.clear();
      return true;
    },
    [request],
  );

  const passMic = useCallback(
    (includeDraft: boolean) => {
      if (!speechTool) return;
      const draft = includeDraft
        ? (textareaRef.current?.plainText ?? "").trim()
        : "";
      if (draft.length > 0) {
        submitAction({ tool: speechTool, message: draft, done: true });
      } else if (spokenCount > 0) {
        submitAction({ tool: speechTool, done: true });
      } else {
        submitAction({
          tool: speechTool,
          message: defaultPassText(speechTool),
          done: true,
        });
      }
    },
    [speechTool, spokenCount, submitAction],
  );

  const handleTextareaSubmit = useCallback(() => {
    if (!speechTool) return;
    const raw = textareaRef.current?.plainText ?? "";
    const trimmed = raw.trim();
    if (trimmed === "/pass" || trimmed === "/过") {
      passMic(false);
      return;
    }
    if (!trimmed) {
      if (spokenCount > 0) {
        passMic(false);
      } else {
        setErrorMsg("请输入发言内容，或按 Tab / 输入 /pass 直接过麦。");
      }
      return;
    }
    const autoDone = spokenCount + 1 >= maxTurnMessages;
    submitAction({
      tool: speechTool,
      message: trimmed,
      done: autoDone,
    });
  }, [speechTool, spokenCount, maxTurnMessages, passMic, submitAction]);

  useKeyboard((key) => {
    if (!pending) return;

    if (isTextTool) {
      if (key.name === "tab" || (key.ctrl && key.name === "d")) {
        passMic(true);
      }
      return;
    }

    if (options.length === 0) return;

    if (key.name === "left" || key.name === "h") {
      setSelectedIdx((i) => (i - 1 + options.length) % options.length);
      return;
    }
    if (key.name === "right" || key.name === "l") {
      setSelectedIdx((i) => (i + 1) % options.length);
      return;
    }
    if (key.name === "return" || key.name === "space") {
      const chosen = options[selectedIdx];
      if (chosen) submitAction(chosen.action);
      return;
    }
    if (key.name && /^[0-9]$/.test(key.name)) {
      const num = Number(key.name);
      if (num === 0) {
        const nullOpt = options.find(
          (o) =>
            ("target" in o.action && o.action.target === null) ||
            (o.action.tool === "witch_act" && o.action.decision === "pass"),
        );
        if (nullOpt) submitAction(nullOpt.action);
      } else {
        const seatOptIdx = options.findIndex(
          (o) => "target" in o.action && (o.action.target as SeatId | null) === num,
        );
        if (seatOptIdx >= 0) {
          setSelectedIdx(seatOptIdx);
        }
      }
    }
  });

  if (!pending) return null;

  return (
    <box
      flexShrink={0}
      flexDirection="column"
      backgroundColor={theme.bg.panel}
    >
      {/* Gold-accented Action Header Cap */}
      <box
        flexShrink={0}
        height={1}
        backgroundColor={theme.bg.dayTint}
        paddingRight={1}
        flexDirection="row"
        justifyContent="space-between"
        alignItems="center"
      >
        <text>
          <span bg={theme.accent.gold} fg={theme.ink.inverse}>
            <strong>{` ${GLYPH.target} 轮到你行动 `}</strong>
          </span>
          <span fg={theme.ink.primary}>
            <strong>{`  ${request.seat}号 · ${TOOL_LABELS[pending.tool]}`}</strong>
          </span>
        </text>
        {isTextTool && spokenCount > 0 ? (
          <text>
            <span bg={theme.accentTint.sage} fg={theme.accent.sage}>
              {` 已发 ${spokenCount}/${maxTurnMessages} 条 `}
            </span>
          </text>
        ) : null}
      </box>

      {/* Action Body */}
      <box
        flexDirection="column"
        backgroundColor={theme.bg.surface}
        border={["left"]}
        borderColor={theme.accent.gold}
        customBorderChars={THICK_RAIL_CHARS}
        paddingLeft={1}
        paddingRight={2}
        paddingBottom={0}
        gap={1}
      >
        <text fg={theme.ink.secondary}>{pending.promptHint}</text>

        {isTextTool && speechTool ? (
          <box flexDirection="column" gap={0}>
            <box
              flexDirection="row"
              alignItems="flex-start"
              gap={1}
              height={clampedInputHeight}
            >
              <box
                flexGrow={1}
                flexDirection="row"
                alignItems="flex-start"
                gap={1}
                height={clampedInputHeight}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={theme.bg.elevated}
                onMouseDown={() => textareaRef.current?.focus()}
              >
                <text selectable={false} fg={theme.accent.gold}>
                  {GLYPH.selected}
                </text>
                <textarea
                  ref={textareaRef}
                  focused
                  wrapMode="word"
                  keyBindings={CHAT_TEXTAREA_KEYBINDINGS}
                  backgroundColor={theme.bg.elevated}
                  focusedBackgroundColor={theme.bg.elevated}
                  textColor={theme.ink.primary}
                  focusedTextColor={theme.ink.primary}
                  placeholderColor={theme.ink.muted}
                  placeholder={
                    spokenCount > 0
                      ? "继续补充（Enter 发送，Shift+Enter 换行），或空回车 / Tab 过麦..."
                      : "输入发言按 Enter 发送（Shift+Enter 换行，可连发多条），Tab / /pass 过麦..."
                  }
                  style={{ flexGrow: 1, height: clampedInputHeight }}
                  onSubmit={handleTextareaSubmit}
                />
              </box>
              <box
                flexShrink={0}
                height={1}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={
                  spokenCount > 0 ? theme.accent.gold : theme.bg.elevated
                }
                onMouseDown={() => passMic(true)}
              >
                <text
                  selectable={false}
                  fg={spokenCount > 0 ? theme.ink.inverse : theme.ink.secondary}
                >
                  <strong>{spokenCount > 0 ? "过麦 (Tab)" : "直接过 (Tab)"}</strong>
                </text>
              </box>
            </box>
            <text>
              <span bg={theme.bg.elevated} fg={theme.ink.primary}>
                {" Enter "}
              </span>
              <span fg={theme.ink.muted}>
                {spokenCount > 0 ? " 继续发送  " : " 发送  "}
              </span>
              <span bg={theme.bg.elevated} fg={theme.ink.primary}>
                {" Shift+Enter "}
              </span>
              <span fg={theme.ink.muted}>{" 换行  "}</span>
              <span bg={theme.bg.elevated} fg={theme.ink.primary}>
                {" Tab "}
              </span>
              <span fg={theme.ink.muted}>
                {spokenCount > 0 ? " 结束过麦" : " 直接过麦"}
              </span>
            </text>
          </box>
        ) : (
          <box flexDirection="column" gap={0} minHeight={clampedInputHeight + 1}>
            <box flexDirection="row" gap={1} flexWrap="wrap">
              {options.map((opt, idx) => {
                const active = idx === selectedIdx;
                return (
                  <box
                    key={`${opt.label}-${idx}`}
                    paddingLeft={1}
                    paddingRight={1}
                    backgroundColor={active ? theme.accent.gold : theme.bg.elevated}
                    onMouseDown={() => {
                      setSelectedIdx(idx);
                      submitAction(opt.action);
                    }}
                  >
                    <text
                      selectable={false}
                      fg={active ? theme.ink.inverse : theme.ink.primary}
                    >
                      {active ? (
                        <strong>{`${GLYPH.selected} ${opt.label}`}</strong>
                      ) : (
                        opt.label
                      )}
                    </text>
                  </box>
                );
              })}
            </box>
            <text>
              <span bg={theme.bg.elevated} fg={theme.ink.primary}>
                {" ←→ "}
              </span>
              <span fg={theme.ink.muted}>{" 切换  "}</span>
              <span bg={theme.bg.elevated} fg={theme.ink.primary}>
                {" Enter "}
              </span>
              <span fg={theme.ink.muted}>{" 确认  "}</span>
              <span bg={theme.bg.elevated} fg={theme.ink.primary}>
                {" 1-9 / 0 "}
              </span>
              <span fg={theme.ink.muted}>{" 快选座位 / 弃权"}</span>
            </text>
          </box>
        )}

        {errorMsg ? (
          <text>
            <span bg={theme.accentTint.crimson} fg={theme.accent.crimson}>
              {` ${GLYPH.warn} ${errorMsg} `}
            </span>
          </text>
        ) : null}
      </box>
    </box>
  );
}
