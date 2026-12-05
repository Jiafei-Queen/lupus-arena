import type { Action, SeatId } from "@lupus/protocol";
import type { HumanPromptRequest } from "@lupus/runtime";
import { useKeyboard } from "@opentui/react";
import { useEffect, useMemo, useState } from "react";
import { TOOL_LABELS } from "../format.ts";
import { GLYPH, useTheme } from "../theme.ts";

interface HumanActionBarProps {
  request: HumanPromptRequest;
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

export function HumanActionBar({ request }: HumanActionBarProps) {
  const { theme } = useTheme();
  const pending = request.view.pendingAction;
  const isTextTool =
    pending?.tool === "day_speak" ||
    pending?.tool === "last_words" ||
    pending?.tool === "wolf_chat";

  const options = useMemo(() => buildOptions(request), [request]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [textValue, setTextValue] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIdx(0);
    setTextValue("");
    setErrorMsg(null);
  }, [request]);

  const submitAction = (action: Action) => {
    const res = request.submit({ action });
    if (!res.ok) {
      setErrorMsg(res.error);
    } else {
      setErrorMsg(null);
    }
  };

  useKeyboard((key) => {
    if (!pending || isTextTool) return;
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
      backgroundColor={theme.bg.surface}
      border={["top"]}
      borderColor={theme.accent.gold}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
    >
      <text>
        <span fg={theme.accent.gold}>
          <strong>{`${GLYPH.target} 轮到你行动`}</strong>
        </span>
        <span fg={theme.ink.muted}>{`  ${request.seat}号  ${TOOL_LABELS[pending.tool]}`}</span>
      </text>
      <text fg={theme.ink.secondary}>{pending.promptHint}</text>

      {isTextTool ? (
        <box flexDirection="row" alignItems="center" gap={1} height={1} marginTop={1}>
          <text fg={theme.accent.gold}>{GLYPH.selected}</text>
          <input
            focused
            value={textValue}
            placeholder="输入发言内容，按 Enter 提交..."
            style={{ flexGrow: 1 }}
            onInput={setTextValue}
            onSubmit={(val) => {
              const trimmed = val.trim();
              if (!trimmed) {
                setErrorMsg("发言内容不能为空。");
                return;
              }
              if (pending.tool === "day_speak") {
                submitAction({ tool: "day_speak", message: trimmed });
              } else if (pending.tool === "last_words") {
                submitAction({ tool: "last_words", message: trimmed });
              } else if (pending.tool === "wolf_chat") {
                submitAction({ tool: "wolf_chat", message: trimmed });
              }
            }}
          />
        </box>
      ) : (
        <box flexDirection="row" gap={1} flexWrap="wrap" marginTop={1}>
          {options.map((opt, idx) => {
            const active = idx === selectedIdx;
            return (
              <box
                key={`${opt.label}-${idx}`}
                paddingLeft={1}
                paddingRight={1}
                backgroundColor={active ? theme.accent.gold : theme.bg.elevated}
              >
                <text fg={active ? theme.ink.inverse : theme.ink.primary}>
                  {active ? `${GLYPH.selected} ${opt.label}` : opt.label}
                </text>
              </box>
            );
          })}
          <text fg={theme.ink.muted}>{"  ←→ 切换   Enter 确认"}</text>
        </box>
      )}

      {errorMsg ? (
        <text fg={theme.accent.crimson}>{`${GLYPH.warn} ${errorMsg}`}</text>
      ) : null}
    </box>
  );
}
