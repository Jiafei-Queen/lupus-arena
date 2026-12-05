# Lupus 板子预设、规则与状态机

## 1. MVP (v0.1) 预设配置

首版内置两套标准预设，规则全部参数化至 `PresetConfig`（位于 `@lupus/core`），首版**不包含警长竞选**，**完整支持遗言**。

| 配置项 | `6p-standard`（6人标准局） | `9p-standard`（9人预女猎） |
| :--- | :--- | :--- |
| 角色配置 | 2 狼 + 预言家 + 女巫 + 2 民 | 3 狼 + 预言家 + 女巫 + 猎人 + 3 民 |
| 胜利条件 | 屠边（全神死或全民死）或 狼数 ≥ 好人数 | 屠边（全神死或全民死） |
| 女巫自救 | 首夜允许自救 | 首夜允许自救 |
| 女巫双药 | 同夜不可同时使用解药和毒药 | 同夜不可同时使用解药和毒药 |
| 猎人开枪 | 无猎人 | 被刀或被放逐可开枪；被女巫毒死不可开枪 |
| 遗言机制 | 首夜死亡有遗言；白天放逐有遗言；后续夜晚死亡无遗言 | 同左 |
| 狼队夜聊 | 最多 1 轮顺序密聊 + 并发落刀（平票随机） | 同左 |
| 白天投票 | 最高票平票进入 1 轮 PK 发言 → 再次投票（再平票则平安日）；唯一最高票需得票 ≥ 投票人数 / 2 方可放逐，否则平安日 | 同左 |

---

## 2. 核心状态机（FSM）

状态机采用**纯函数步进模型**：`step(state, action) -> { nextState, events, pending }`。

```mermaid
stateDiagram-v2
    [*] --> Setup: 分配身份与座位
    Setup --> Night_WolfChat: 第 1 夜开始

    state "夜晚阶段 (Night)" as Night {
        Night_WolfChat --> Night_WolfKill: 狼队密聊完成
        Night_WolfKill --> Night_Seer: 确定刀口
        Night_Seer --> Night_Witch: 预言家查验(若存活)
        Night_Witch --> Night_Resolve: 女巫行动(若存活)
    }

    Night_Resolve --> CheckWin_Dawn: 结算夜晚死亡(刀口/解药/毒药)
    CheckWin_Dawn --> GameOver: 满足胜负条件
    CheckWin_Dawn --> Dawn_Hunter: 死者含非毒死猎人
    Dawn_Hunter --> CheckWin_Dawn: 猎人开枪结算
    CheckWin_Dawn --> Dawn_LastWords: 首夜有死者
    Dawn_LastWords --> Day_Discuss: 首夜遗言结束
    CheckWin_Dawn --> Day_Discuss: 平安夜或非首夜

    state "白天阶段 (Day)" as Day {
        Day_Discuss --> Day_Vote: 存活玩家按序发言完毕
        Day_Vote --> Day_PK_Discuss: 最高票平票(首次)
        Day_PK_Discuss --> Day_PK_Vote: PK 发言完毕
        Day_PK_Vote --> Day_Resolve: 二次投票结算
        Day_Vote --> Day_Resolve: 唯一最高票或全员弃票
    }

    Day_Resolve --> Night_WolfChat: 平安日(无人出局)
    Day_Resolve --> CheckWin_Day: 有人被放逐
    CheckWin_Day --> GameOver: 满足胜负条件(无遗言)
    CheckWin_Day --> Day_LastWords: 游戏继续
    Day_LastWords --> Day_Hunter: 放逐者是猎人
    Day_Hunter --> CheckWin_DayAfterHunter: 猎人开枪结算
    CheckWin_DayAfterHunter --> GameOver: 满足胜负条件
    CheckWin_DayAfterHunter --> Night_WolfChat: 进入下一夜
    Day_LastWords --> Night_WolfChat: 放逐者非猎人，进入下一夜
    GameOver --> [*]
```

---

## 3. 并发与串行调度策略

| 阶段 | 调度方式 | 说明 |
| :--- | :--- | :--- |
| `Night_WolfChat` | 串行 | 存活狼人 ≥ 2 时按座位顺序密聊 1 轮，后发言狼人可见前队友发言；仅剩 1 狼时跳过直接落刀 |
| `Night_WolfKill` | 并发 | 存活狼人同时提交刀口，多数决；若平票由注入的 RNG 随机决定 |
| `Night_Seer` | 单人 | 仅存活预言家行动；若已出局则状态机静默跳过 |
| `Night_Witch` | 单人 | 仅存活女巫行动（获知当夜刀口，若解药未用）；若已出局则静默跳过 |
| `Day_Discuss` / `Day_PK_Discuss` | 串行 | 按座位号顺序（每日可顺时针轮换首置位）逐个发言 |
| `Day_Vote` / `Day_PK_Vote` | 并发 | 所有存活玩家同时暗投，收齐后统一公布票型与结果 |
| `Dawn_LastWords` / `Day_LastWords` | 串行 | 按出局顺序发表遗言 |
| `Dawn_Hunter` / `Day_Hunter` | 单人 | 猎人决定开枪目标或放弃开枪 |

> **防侧信道提示**：在真人参战模式下，若预言家或女巫已出局，Runtime 在跳过对应夜晚阶段时可注入短暂的随机等待，避免真人玩家通过“天亮速度变快”推断神职存活状态。
