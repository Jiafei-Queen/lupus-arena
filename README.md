# Lupus

**Lupus** 是一款以 **TUI（OpenTUI）** 为主界面、同时支持 **Web** 与 **桌面端（Tauri）** 的 AI 狼人杀博弈引擎与多模型对战平台。

支持 **纯 AI 互搏上帝视角观战** 与 **真人下场参战**，采用全量 Append-Only 历史上下文设计，最大化利用现代大模型的长上下文窗口与 Prompt Caching 能力。

## 技术栈

- **运行时与包管理**：Bun + TypeScript (Monorepo)
- **TUI（主界面）**：[OpenTUI](https://opentui.com) (`@opentui/core` + `@opentui/react`)
- **LLM 接入层**：Vercel AI SDK（原生支持 OpenAI Responses API / Anthropic / Google Gemini / DeepSeek 等）
- **协议与校验**：Zod（所有事件、动作与工具调用严格强类型校验，工具名称统一使用小写蛇形 `snake_case`）
- **Web / 桌面端**：Web 前端 + Tauri 壳（通过统一事件流接入 Runtime）

## 目录结构

```text
lupus/
├── docs/
│   ├── architecture.md        # 系统架构、模块依赖铁律与核心边界
│   ├── rules-and-fsm.md       # 6人/9人预设规则与核心状态机 (FSM)
│   └── protocol-and-tools.md  # 事件协议、snake_case 工具调用规范与缓存友好上下文
├── packages/
│   ├── protocol/              # 共享协议与 Zod Schema (GameEvent / Action / Visibility)
│   ├── core/                  # 纯游戏规则引擎与有限状态机 (零 I/O、零 LLM 依赖)
│   ├── ai/                    # Vercel AI SDK 适配层、Prompt 构建与重试容错
│   └── runtime/               # 对局编排 (GameRunner)、事件持久化与 WS/RPC 服务
└── apps/
    ├── tui/                   # OpenTUI 终端主界面
    ├── web/                   # Web 观战与人机对战前端
    └── desktop/               # Tauri 桌面端壳
```

## 快速开始

```bash
# 安装依赖
bun install

# 全局类型检查
bun run typecheck

# 启动 TUI 模板预览
bun run tui

# 构建当前平台的独立二进制（输出至 dist/lupus）
bun run build
./dist/lupus
```

## 文档导航

1. [系统架构与边界设计](docs/architecture.md)
2. [板子预设、规则与状态机](docs/rules-and-fsm.md)
3. [事件协议、工具调用规范与上下文设计](docs/protocol-and-tools.md)
