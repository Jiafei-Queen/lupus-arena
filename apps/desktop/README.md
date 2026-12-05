# @lupus/desktop

Tauri 桌面端壳工程占位目录。

规划职责：
- 复用 `apps/web` 作为渲染层
- 通过 Tauri Sidecar 或本地进程管理启动/连接 `@lupus/runtime`
- 提供系统通知与本地对局回放文件管理
