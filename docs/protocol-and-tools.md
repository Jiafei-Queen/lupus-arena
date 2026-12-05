# Lupus 事件协议、工具调用规范与上下文设计

## 1. 事件可见性模型（`Visibility`）

每条 `GameEvent` 必须携带显式的 `visibility` 字段，由 `@lupus/core` 的 `projectView()` 执行严格裁剪：

```ts
type Visibility =
  | { scope: "public" }                // 所有玩家与观战者可见
  | { scope: "wolves" }                // 仅狼人阵营可见（狼队夜聊、刀口）
  | { scope: "player"; seat: number }  // 仅指定座位可见（底牌、验人结果、女巫刀口、自己的 thought）
  | { scope: "god" };                  // 仅上帝观战/回放审计可见
```

---

## 2. 函数调用工具规范（小写蛇形 `snake_case`）

所有供 LLM 调用的工具名称与状态机 `Action` 名称保持 **1:1 严格一致**，统一使用小写蛇形（`snake_case`）：

| 工具名称 | 适用阶段 | 参数 Schema | 说明 |
| :--- | :--- | :--- | :--- |
| `wolf_chat` | `Night_WolfChat` | `{ message: string }` | 狼人夜间密聊发言，仅狼队可见 |
| `wolf_kill` | `Night_WolfKill` | `{ target: number }` | 狼人提交今晚击杀目标座位号 |
| `seer_check` | `Night_Seer` | `{ target: number }` | 预言家查验一名存活玩家阵营（好人/狼人） |
| `witch_act` | `Night_Witch` | `{ decision: "save" \| "poison" \| "pass", target?: number }` | 女巫使用解药、毒药或空过（`poison` 时必填 `target`） |
| `hunter_shoot` | `Dawn_Hunter` / `Day_Hunter` | `{ target: number \| null }` | 猎人出局时开枪带走一名存活玩家，或 `null` 放弃开枪 |
| `day_speak` | `Day_Discuss` / `Day_PK_Discuss` | `{ message: string }` | 白天公开发言，所有人可见 |
| `cast_vote` | `Day_Vote` / `Day_PK_Vote` | `{ target: number \| null }` | 白天放逐投票，传座位号或 `null` 表示弃票 |
| `last_words` | `Dawn_LastWords` / `Day_LastWords` | `{ message: string }` | 出局玩家发表遗言，所有人可见 |

### 合法性与容错边界

1. 每次调用 LLM 时，`@lupus/ai` 仅暴露**当前阶段允许的工具**（例如投票阶段只暴露 `cast_vote`），从工具集层面收窄模型误操作空间。
2. 动作返回后先经过 `@lupus/core` 的确定性校验（如目标是否存活、女巫是否还有对应药水、不能自查等）。
3. 校验失败时，将明确的错误信息追加回当前回合对话，最多重试 `N` 次（默认 `2` 次）；仍失败则执行安全降级（如 `cast_vote(null)`、`witch_act("pass")`、`hunter_shoot(null)` 或从合法目标中随机选择），并记录 `scope: "god"` 的审计事件。

---

## 3. 全量历史 + Prompt Caching 友好上下文设计

鉴于现代主流模型普遍具备 128K ~ 1M+ 上下文窗口，6~9 人局全量历史通常仅数万 token，首版**不做有损摘要压缩**，直接保留完整历史，并严格遵循 **Append-Only（只追加、不改前缀）** 原则以最大化 Prompt Caching 命中率：

```text
[System Prompt]  (整局固定不变 → 100% 命中缓存)
  - 狼人杀规则说明（由当前 PresetConfig 动态生成）
  - 你的座位号、底牌身份、胜利目标
  - 博弈策略提示与工具调用要求

[History Messages]  (按事件时间顺序只增不改 → 高比例命中缓存)
  - user:      系统公告 / 其他玩家的可见发言 / 投票结果 / 仅自己可见的查验或刀口信息
  - assistant: 自己历史回合的 thought（私有内心独白）+ 已执行的 tool_call
  - tool:      tool_result（系统确认回执）

[Current Turn Prompt]  (仅在末尾追加当前回合指令)
  - 当前天数与阶段
  - 当前存活座位列表与本回合合法可选目标
```

### 关键收益

- **逻辑一致性极高**：每个 AI 能在完整记忆中保留自己先前埋下的逻辑线与私有 `thought`，不会因为摘要压缩丢失关键投票细节或发言矛盾点。
- **成本与延迟可控**：前序消息字节级稳定，可直接命中 OpenAI / Anthropic / Google Gemini 的上下文缓存。
