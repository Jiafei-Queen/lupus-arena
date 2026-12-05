# Lupus 系统架构与边界设计

## 1. 设计目标

1. **TUI 优先，多端复用**：终端（OpenTUI）作为一等公民，同时无缝支持 Web 与 Tauri 桌面端，三端共享同一套协议与引擎。
2. **严格的信息隔离**：从类型系统与数据投影层彻底杜绝非完全信息博弈中的“上帝视角泄露”。
3. **AI 与真人平等**：纯 AI 互搏、1 真人 + N AI、多人联机、甚至中途接管 AI，共享同一套引擎代码。
4. **可回放、可评测、可分叉**：以事件溯源（Event Sourcing）作为唯一事实来源，方便做多模型胜率评测与 Prompt 消融实验。

---

## 2. Monorepo 分层与依赖铁律

```text
apps/tui ──┐
apps/web ──┼──▶ packages/runtime ──▶ packages/core ──▶ packages/protocol
apps/desk ─┘          │                                       ▲
                      └────────────▶ packages/ai ─────────────┘
```

### 各模块职责与禁止越界清单

| 模块 | 职责 | 严格禁止 |
| :--- | :--- | :--- |
| `@lupus/protocol` | 定义 `GameEvent`、`Action`、`Visibility`、`PlayerView`、RPC/WS 消息的 Zod Schema | 禁止依赖任何业务逻辑、LLM SDK 或运行时 I/O |
| `@lupus/core` | 纯函数状态机（FSM）、规则校验、胜负判定、`projectView()` 视角裁剪 | 禁止引入网络、文件 I/O、定时器、随机数（需外部注入 seed/RNG）、LLM SDK |
| `@lupus/ai` | Vercel AI SDK 封装、Append-Only 上下文构建、工具调用解析与非法动作自动重试 | 禁止直接修改游戏状态；禁止读取 `GodState`（只能接收 `PlayerView`） |
| `@lupus/runtime` | `GameRunner` 编排、统一 `PlayerController` 调度、JSONL/SQLite 持久化、本地/WS 事件总线 | 禁止在 runtime 中重复实现规则判断（必须交由 `core` 校验） |
| `apps/tui` / `web` / `desktop` | 渲染事件流、提供上帝观战面板或真人交互输入、连接本地或远程 `runtime` | 禁止包含任何狼人杀规则逻辑或直接调用 LLM API |

---

## 3. 四条核心架构边界

### 边界 1：`GodState` vs `PlayerView`（信息可见性隔离）

- `@lupus/core` 内部维护唯一的 `GodState`（含所有玩家真实身份、夜晚全过程、每个 AI 的私密 `thought`）。
- 对外只暴露纯函数 `projectView(godState, perspective)`：
  - `PlayerView(seat)`：严格过滤为该座位合法可见的事件流与状态。
  - `PublicView`：仅含公开信息的普通观战视角。
  - `GodView`：上帝观战/复盘视角（全量可见）。
- **铁律**：`@lupus/ai` 与真人客户端（对局进行中）永远只能获得 `PlayerView(seat)`。

### 边界 2：统一 `PlayerController` 接口（确定性规则 vs 非确定性决策）

```ts
export interface PlayerController {
  readonly seat: SeatId;
  readonly kind: "ai" | "human";
  readonly label: string;
  decide(
    view: PlayerView,
    legalActions: LegalActionSpec[],
    onStream?: (chunk: StreamChunk) => void,
  ): Promise<PlayerDecision>;
}
```

- **规则校验归 `core`**：非法目标（如投票给已出局玩家、女巫重复用药）直接被状态机拒绝。
- **容错重试归 `ai`**：若模型输出非法工具参数，`@lupus/ai` 捕获校验错误并把原因反馈给模型重选；超过最大重试次数则降级为合法默认动作（如弃票/空过），保证对局永不卡死。

### 边界 3：`thought` / `speech` / `action` 三通道分离

AI 的每一次回合输出严格拆分为三个语义通道：
1. `thought`：私密思考（模型原生 Reasoning/Thinking 或显式内心独白），仅以 `scope: "player"` 写入该玩家私有记忆和 `GodState`，绝不广播给其他玩家，但 TUI 上帝视角可实时流式围观。
2. `speech`：公开发言或狼人夜聊，按阶段权限实时流式推送。
3. `action`：强类型结构化工具调用（小写蛇形命名），经 Zod 校验后驱动状态机流转。

### 边界 4：Event Sourcing（事件流作为唯一事实来源）

- 对局所有状态变更均生成有序 `GameEvent`，顺序追加写入单局 JSONL 文件（可选索引至 SQLite）。
- 任何客户端断线重连后，只需拉取事件流即可完整重建当前视图。
- 支持从任意事件序号截断恢复 `GodState`，用于对局回放与 Prompt/模型分叉实验。

---

## 4. 运行模式与多端边界

`@lupus/runtime` 支持两种挂载方式，客户端通过统一的事件订阅/指令接口通信：

1. **进程内直连模式（TUI 默认）**：终端运行 `lupus` 时，TUI 在同一 Bun 进程内直接实例化 `GameRunner`，零网络配置、零额外延迟。
2. **Daemon / Server 模式**：运行 `lupus serve` 启动本地 HTTP + WebSocket 服务，供 `apps/web` 与 `apps/desktop`（Tauri）接入；TUI 亦可通过 `lupus attach ws://...` 连接正在进行的对局。

### TUI 主界面布局规划（OpenTUI）

```text
┌─ Seats ───────────┬─ Public & Event Stream ───────────────┬─ Inspector / Mind ──────┐
│ 1. [Alive] GPT    │ [Night 1] 天黑请闭眼...                │ [God View / Seat #2]    │
│ 2. [Alive] Claude │ [Day 1] 昨夜 4号 死亡 (有遗言)         │ 2号 (狼人) 内心独白:     │
│ 3. [You]   Human  │ [4号 遗言]: 我是预言家，昨夜查了2号...  │ "4号跳预言家查杀我..."   │
│ 4. [Dead]  Gemini │ [2号 发言] (streaming...): ▍          │                         │
├───────────────────┴───────────────────────────────────────┴─────────────────────────┤
│ [Mode: Spectator / Human]  [Phase: Day 1 - 发言阶段]  快捷键: Tab 切栏 / Space 暂停  │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

- **纯 AI 观战模式**：默认开启 `GodView`，可切换查看任意 AI 实时内心独白、暂停/单步推进。
- **真人下场模式**：强制锁定 `PlayerView(humanSeat)`，隐藏其他玩家底牌与内心独白，对局结束后自动解锁完整 `GodView` 复盘。
