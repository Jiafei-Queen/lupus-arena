import { describe, expect, test } from "bun:test";
import type { GameEvent, GodSeatInfo, PublicSeatInfo } from "@lupus/protocol";
import { testRender } from "@opentui/react/test-utils";
import { act, useState } from "react";
import { EventFeed, resolveSeatRoleBadge } from "../components/EventFeed.tsx";
import { GameScreen } from "../components/GameScreen.tsx";
import { InspectorPanel } from "../components/InspectorPanel.tsx";
import { Lobby } from "../components/Lobby.tsx";
import {
  clampChatInputHeight,
  clampFeedHeight,
  clampSidebarWidth,
  computeSidebarPaneHeights,
  computeSidebarSplitPercentFromHeight,
  computeVerticalDragWidth,
  ResizeHandle,
} from "../components/ui.tsx";
import {
  DEFAULT_TUI_SETTINGS,
  type GameLaunchConfig,
  type LineupProfile,
  type TuiSettings,
} from "../config.ts";
import {
  PhaseThemeProvider,
  THEMES,
  ThemeProvider,
  useTheme,
  type DayNightThemeMode,
  type PhaseTone,
} from "../theme.ts";

const SAMPLE_PROFILES: LineupProfile[] = [
  {
    id: "demo",
    name: "Demo 演示机器人",
    description: "测试用机器人",
    mode: "demo",
  },
];

const SAMPLE_SEATS: GodSeatInfo[] = [
  { seat: 1, name: "Demo-1", kind: "ai", alive: true, role: "seer", camp: "villagers" },
  { seat: 2, name: "Demo-2", kind: "ai", alive: true, role: "werewolf", camp: "werewolves" },
];

const SAMPLE_EVENTS: GameEvent[] = [
  {
    seq: 1,
    day: 1,
    phase: "Day_Discuss",
    timestamp: "2026-01-01T00:00:00.000Z",
    visibility: { scope: "public" },
    type: "day_speech",
    seat: 1,
    message: "HELLO_ALIGN_MARKER",
    isPK: false,
  },
];

describe("@lupus/tui layout math, tabs, alignment, and drag handles", () => {
  test("computes clamped sidebar widths, right-sidebar drag inversion, and pane heights", () => {
    expect(clampSidebarWidth(34, 120)).toBe(34);
    expect(clampSidebarWidth(10, 120)).toBe(22);
    expect(clampSidebarWidth(100, 120)).toBe(64);
    // Leaves at least 30 cols for main pane + 1 col for vertical handle
    expect(clampSidebarWidth(64, 70)).toBe(39);

    // Left sidebar: dragging right (+6) widens sidebar
    expect(computeVerticalDragWidth(34, 6, "left", 120)).toBe(40);
    // Right sidebar: dragging left (-6) widens sidebar, dragging right (+6) narrows it
    expect(computeVerticalDragWidth(34, -6, "right", 120)).toBe(40);
    expect(computeVerticalDragWidth(34, 6, "right", 120)).toBe(28);

    // Sidebar vertical split
    const split50 = computeSidebarPaneHeights(31, 50);
    expect(split50.seatHeight).toBe(15);
    expect(split50.inspectorHeight).toBe(15);

    const split30 = computeSidebarPaneHeights(31, 30);
    expect(split30.seatHeight).toBe(9);
    expect(split30.inspectorHeight).toBe(21);

    expect(computeSidebarSplitPercentFromHeight(18, 31)).toBe(60);
    expect(computeSidebarSplitPercentFromHeight(1, 31)).toBe(20);
    expect(computeSidebarSplitPercentFromHeight(30, 31)).toBe(80);

    // Chat input height clamping
    expect(clampChatInputHeight(5, 30)).toBe(5);
    expect(clampChatInputHeight(20, 30)).toBe(12);
    expect(clampChatInputHeight(10, 15)).toBe(4);

    // Feed height clamping & snap-to-auto near bottom
    expect(clampFeedHeight(0, 30)).toBe(0);
    expect(clampFeedHeight(15, 30)).toBe(15);
    expect(clampFeedHeight(29, 30)).toBe(0);
    expect(clampFeedHeight(3, 30)).toBe(6);
  });

  test("Lobby splits settings into 游戏 and TUI 设置 tabs and edits alignment & sidebar position", async () => {
    let latestSettings: TuiSettings = { ...DEFAULT_TUI_SETTINGS };

    function Harness() {
      const [settings, setSettings] = useState<TuiSettings>(DEFAULT_TUI_SETTINGS);
      return (
        <ThemeProvider
          themeId={settings.theme}
          onChangeTheme={(theme) => {
            setSettings((prev) => {
              const next = { ...prev, theme };
              latestSettings = next;
              return next;
            });
          }}
        >
          <Lobby
            profiles={SAMPLE_PROFILES}
            settings={settings}
            onUpdateSettings={(patch) => {
              setSettings((prev) => {
                const next = { ...prev, ...patch };
                latestSettings = next;
                return next;
              });
            }}
            onStartGame={() => {}}
            onOpenReplay={() => {}}
            onQuit={() => {}}
          />
        </ThemeProvider>
      );
    }

    const setup = await testRender(<Harness />, { width: 100, height: 34 });
    try {
      await setup.renderOnce();
      const gameFrame = setup.captureCharFrame();
      expect(gameFrame).toContain("1 游戏");
      expect(gameFrame).toContain("2 TUI 设置");
      expect(gameFrame).toContain("预设规则");
      expect(gameFrame).not.toContain("消息对齐");
      expect(gameFrame).not.toContain("侧边栏位置");

      // Switch to TUI 设置 tab using Tab key
      await act(async () => {
        setup.mockInput.pressTab();
      });
      await setup.renderOnce();
      const tuiFrame = setup.captureCharFrame();
      expect(tuiFrame).toContain("昼夜主题");
      expect(tuiFrame).toContain("浅昼深夜");
      expect(tuiFrame).toContain("消息对齐");
      expect(tuiFrame).toContain("侧边栏位置");
      expect(tuiFrame).toContain("侧边栏宽度");
      expect(tuiFrame).toContain("侧栏上下比");
      expect(tuiFrame).toContain("聊天框高度");
      expect(tuiFrame).not.toContain("预设规则");

      // Move down to 昼夜主题 (index 1) and cycle contrast -> subtle -> off
      await act(async () => {
        setup.mockInput.pressArrow("down");
      });
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      expect(latestSettings.dayNightTheme).toBe("subtle");
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      expect(latestSettings.dayNightTheme).toBe("off");

      // Move down to 消息对齐 (index 2) and cycle left -> center -> right
      await act(async () => {
        setup.mockInput.pressArrow("down");
      });
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      expect(latestSettings.messageAlign).toBe("center");
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      expect(latestSettings.messageAlign).toBe("right");

      // Move down 3 rows to 侧边栏位置 (index 5) and toggle left -> right
      await act(async () => {
        setup.mockInput.pressArrow("down");
      });
      await act(async () => {
        setup.mockInput.pressArrow("down");
      });
      await act(async () => {
        setup.mockInput.pressArrow("down");
      });
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      expect(latestSettings.sidebarPosition).toBe("right");
    } finally {
      await setup.dispose();
    }
  });

  test("EventFeed aligns chat message column left, center, and right", async () => {
    const findMarkerColumn = async (align: "left" | "center" | "right") => {
      const setup = await testRender(
        <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
          <box width="100%" height="100%">
            <EventFeed
              events={SAMPLE_EVENTS}
              seats={SAMPLE_SEATS}
              messageWidth={40}
              messageAlign={align}
              focused={false}
            />
          </box>
        </ThemeProvider>,
        { width: 120, height: 18 },
      );
      try {
        await setup.renderOnce();
        const lines = setup.captureCharFrame().split("\n");
        const line = lines.find((l) => l.includes("HELLO_ALIGN_MARKER"));
        expect(line).toBeDefined();
        return line!.indexOf("HELLO_ALIGN_MARKER");
      } finally {
        await setup.dispose();
      }
    };

    const leftCol = await findMarkerColumn("left");
    const centerCol = await findMarkerColumn("center");
    const rightCol = await findMarkerColumn("right");

    expect(leftCol).toBeLessThan(centerCol - 15);
    expect(centerCol).toBeLessThan(rightCol - 15);
  });

  test("GameScreen renders sidebar on left or right and persists dragged width, sidebar split, and feed height", async () => {
    const config: GameLaunchConfig = {
      presetId: "6p-standard",
      mode: "god",
      humanSeat: 1,
      humanName: "玩家",
      profileId: "demo",
      saveReplay: false,
      seed: 42,
    };

    const patches: Array<Partial<TuiSettings>> = [];

    const renderHeaderColumns = async (sidebarPosition: "left" | "right") => {
      const setup = await testRender(
        <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
          <GameScreen
            config={config}
            profile={SAMPLE_PROFILES[0]!}
            messageWidth={76}
            messageAlign="left"
            scrollLines={3}
            sidebarPosition={sidebarPosition}
            sidebarWidth={34}
            sidebarSplitPercent={50}
            chatInputHeight={2}
            feedHeight={0}
            onUpdateSettings={(patch) => patches.push(patch)}
            onExitToLobby={() => {}}
          />
        </ThemeProvider>,
        { width: 120, height: 28 },
      );
      try {
        await setup.renderOnce();
        const lines = setup.captureCharFrame().split("\n");
        const headerLine = lines.find(
          (l) => l.includes("座位") && l.includes("上帝视角"),
        );
        expect(headerLine).toBeDefined();

        if (sidebarPosition === "left") {
          // Vertical handle is at x = 1 (paddingLeft) + 34 (sidebarWidth) = 35
          await act(async () => {
            await setup.mockMouse.drag(35, 10, 41, 10);
          });
          // Horizontal sidebar handle: top chrome (1) + paddingTop (1) + seatHeight (12) = y 14
          await act(async () => {
            await setup.mockMouse.drag(10, 14, 10, 17);
          });
          // Horizontal feed bottom handle: height 28 -> footer at y=27, feed handle at y=26
          await act(async () => {
            await setup.mockMouse.drag(70, 26, 70, 20);
          });
        }

        return {
          seatsCol: headerLine!.indexOf("座位"),
          feedCol: headerLine!.indexOf("上帝视角"),
        };
      } finally {
        await setup.dispose();
      }
    };

    const leftLayout = await renderHeaderColumns("left");
    expect(leftLayout.seatsCol).toBeLessThan(leftLayout.feedCol);
    expect(patches.some((p) => p.sidebarWidth === 40)).toBe(true);
    expect(
      patches.some(
        (p) => typeof p.sidebarSplitPercent === "number" && p.sidebarSplitPercent > 50,
      ),
    ).toBe(true);
    expect(
      patches.some((p) => typeof p.feedHeight === "number" && p.feedHeight > 0),
    ).toBe(true);

    const rightLayout = await renderHeaderColumns("right");
    expect(rightLayout.feedCol).toBeLessThan(rightLayout.seatsCol);
  });

  test("ResizeHandle supports live vertical and horizontal mouse dragging", async () => {
    let lastWidth = 30;
    let committedWidth = 30;
    let lastSeatHeight = 10;
    let committedSeatHeight = 10;

    function DragHarness() {
      const [width, setWidth] = useState(30);
      const [seatHeight, setSeatHeight] = useState(10);
      const [startW, setStartW] = useState(30);
      const [startH, setStartH] = useState(10);

      return (
        <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
          <box flexDirection="row" width="100%" height="100%">
            <box width={width} flexShrink={0} flexDirection="column">
              <box height={seatHeight} flexShrink={0}>
                <text>{`SEAT_H:${seatHeight}`}</text>
              </box>
              <ResizeHandle
                orientation="horizontal"
                onDragStart={() => setStartH(seatHeight)}
                onDragMove={(_, { dy }) => {
                  const next = Math.max(4, Math.min(20, startH + dy));
                  lastSeatHeight = next;
                  setSeatHeight(next);
                }}
                onDragEnd={(_, { dy }) => {
                  const next = Math.max(4, Math.min(20, startH + dy));
                  committedSeatHeight = next;
                  setSeatHeight(next);
                }}
              />
              <box flexGrow={1}>
                <text>INSPECTOR</text>
              </box>
            </box>
            <ResizeHandle
              orientation="vertical"
              onDragStart={() => setStartW(width)}
              onDragMove={(_, { dx }) => {
                const next = Math.max(20, Math.min(60, startW + dx));
                lastWidth = next;
                setWidth(next);
              }}
              onDragEnd={(_, { dx }) => {
                const next = Math.max(20, Math.min(60, startW + dx));
                committedWidth = next;
                setWidth(next);
              }}
            />
            <box flexGrow={1}>
              <text>{`SIDEBAR_W:${width}`}</text>
            </box>
          </box>
        </ThemeProvider>
      );
    }

    const setup = await testRender(<DragHarness />, { width: 100, height: 26 });
    try {
      await setup.renderOnce();
      // Drag vertical handle at x=30 right by +8 cols -> width becomes 38
      await act(async () => {
        await setup.mockMouse.drag(30, 12, 38, 12);
      });
      await setup.renderOnce();
      expect(lastWidth).toBe(38);
      expect(committedWidth).toBe(38);

      // Drag horizontal handle at y=10 (inside sidebar x=10) down by +4 rows -> seatHeight becomes 14
      await act(async () => {
        await setup.mockMouse.drag(10, 10, 10, 14);
      });
      await setup.renderOnce();
      expect(lastSeatHeight).toBe(14);
      expect(committedSeatHeight).toBe(14);
    } finally {
      await setup.dispose();
    }
  });

  test("PhaseThemeProvider dynamically switches descendant theme colors across night, day, and off modes", async () => {
    const observed: Array<{
      phaseTone: PhaseTone;
      dayNightMode: DayNightThemeMode;
      canvas: string;
      panel: string;
      ink: string;
    }> = [];

    function ThemeProbe() {
      const { theme, phaseTone, dayNightMode } = useTheme();
      observed.push({
        phaseTone,
        dayNightMode,
        canvas: theme.bg.canvas,
        panel: theme.bg.panel,
        ink: theme.ink.primary,
      });
      return (
        <box width="100%" height="100%" backgroundColor={theme.bg.canvas}>
          <text fg={theme.ink.primary}>{`${phaseTone}:${theme.bg.panel}`}</text>
        </box>
      );
    }

    let setPhaseTone!: (tone: PhaseTone) => void;
    let setMode!: (mode: DayNightThemeMode) => void;

    function PhaseHarness() {
      const [tone, _setTone] = useState<PhaseTone>("night");
      const [mode, _setMode] = useState<DayNightThemeMode>("contrast");
      setPhaseTone = _setTone;
      setMode = _setMode;
      return (
        <ThemeProvider
          themeId="lupus"
          onChangeTheme={() => {}}
          dayNightMode={mode}
          onChangeDayNightMode={_setMode}
        >
          <PhaseThemeProvider phaseTone={tone}>
            <ThemeProbe />
          </PhaseThemeProvider>
        </ThemeProvider>
      );
    }

    const setup = await testRender(<PhaseHarness />, { width: 60, height: 8 });
    try {
      await setup.renderOnce();
      const nightSnap = observed[observed.length - 1]!;
      expect(nightSnap.phaseTone).toBe("night");

      await act(async () => {
        setPhaseTone("day");
      });
      await setup.renderOnce();
      const daySnap = observed[observed.length - 1]!;
      expect(daySnap.phaseTone).toBe("day");
      expect(daySnap.panel).not.toBe(nightSnap.panel);
      expect(daySnap.canvas).not.toBe(nightSnap.canvas);
      expect(daySnap.ink).not.toBe(nightSnap.ink);

      await act(async () => {
        setMode("off");
      });
      await setup.renderOnce();
      const offDaySnap = observed[observed.length - 1]!;
      await act(async () => {
        setPhaseTone("night");
      });
      await setup.renderOnce();
      const offNightSnap = observed[observed.length - 1]!;
      expect(offDaySnap.panel).toBe(offNightSnap.panel);
      expect(offDaySnap.canvas).toBe(offNightSnap.canvas);
    } finally {
      await setup.dispose();
    }
  });

  test("EventFeed colors player-mode day speeches by role for good players and red for werewolf self & teammates", async () => {
    const theme = THEMES.lupus;
    const publicSeats: PublicSeatInfo[] = [
      { seat: 1, name: "玩家", kind: "human", alive: true },
      { seat: 2, name: "Demo-2", kind: "ai", alive: true },
      { seat: 3, name: "Demo-3", kind: "ai", alive: true },
    ];

    // Good player (seer): own seat gets role color, others remain unknown
    expect(
      resolveSeatRoleBadge(1, publicSeats[0], theme, {
        humanSeat: 1,
        humanRole: "seer",
      }),
    ).toEqual({
      label: "预言家",
      color: theme.roles.seer,
      bg: theme.roleTint.seer,
    });
    expect(
      resolveSeatRoleBadge(2, publicSeats[1], theme, {
        humanSeat: 1,
        humanRole: "seer",
      }),
    ).toBeNull();

    // Good player (villager): own seat gets villager color
    expect(
      resolveSeatRoleBadge(1, publicSeats[0], theme, {
        humanSeat: 1,
        humanRole: "villager",
      }),
    ).toEqual({
      label: "村民",
      color: theme.roles.villager,
      bg: theme.roleTint.villager,
    });

    // Werewolf player: self and wolf teammates both get werewolf red (crimson); others stay unknown
    const wolfSet = new Set([3]);
    expect(
      resolveSeatRoleBadge(1, publicSeats[0], theme, {
        humanSeat: 1,
        humanRole: "werewolf",
        wolfTeammates: wolfSet,
      }),
    ).toEqual({
      label: "狼人",
      color: theme.roles.werewolf,
      bg: theme.roleTint.werewolf,
    });
    expect(
      resolveSeatRoleBadge(3, publicSeats[2], theme, {
        humanSeat: 1,
        humanRole: "werewolf",
        wolfTeammates: wolfSet,
      }),
    ).toEqual({
      label: "狼队友",
      color: theme.roles.werewolf,
      bg: theme.roleTint.werewolf,
    });
    expect(
      resolveSeatRoleBadge(2, publicSeats[1], theme, {
        humanSeat: 1,
        humanRole: "werewolf",
        wolfTeammates: wolfSet,
      }),
    ).toBeNull();

    // God perspective still reveals every seat's actual role
    expect(resolveSeatRoleBadge(2, SAMPLE_SEATS[1], theme)).toEqual({
      label: "狼人",
      color: theme.roles.werewolf,
      bg: theme.roleTint.werewolf,
    });

    // Rendered EventFeed in player mode (werewolf): shows 狼人 for self, 狼队友 for teammate, none for other
    const daySpeeches: GameEvent[] = [
      {
        seq: 1,
        day: 1,
        phase: "Day_Discuss",
        timestamp: "2026-01-01T00:00:00.000Z",
        visibility: { scope: "public" },
        type: "day_speech",
        seat: 1,
        message: "WOLF_SELF_SPEECH",
        isPK: false,
      },
      {
        seq: 2,
        day: 1,
        phase: "Day_Discuss",
        timestamp: "2026-01-01T00:00:01.000Z",
        visibility: { scope: "public" },
        type: "day_speech",
        seat: 2,
        message: "UNKNOWN_SEAT_SPEECH",
        isPK: false,
      },
      {
        seq: 3,
        day: 1,
        phase: "Day_Discuss",
        timestamp: "2026-01-01T00:00:02.000Z",
        visibility: { scope: "public" },
        type: "day_speech",
        seat: 3,
        message: "WOLF_TEAMMATE_SPEECH",
        isPK: false,
      },
    ];

    const setup = await testRender(
      <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
        <box width="100%" height="100%">
          <EventFeed
            events={daySpeeches}
            seats={publicSeats}
            humanSeat={1}
            humanRole="werewolf"
            wolfTeammates={[3]}
            focused={false}
          />
        </box>
      </ThemeProvider>,
      { width: 80, height: 20 },
    );
    try {
      await setup.renderOnce();
      const frame = setup.captureCharFrame();
      expect(frame).toContain("1号");
      expect(frame).toContain("狼人");
      expect(frame).toContain("3号");
      expect(frame).toContain("狼队友");
      expect(frame).toContain("2号");
      expect(frame).not.toContain("村民");
      expect(frame).not.toContain("预言家");
    } finally {
      await setup.dispose();
    }
  });

  test("EventFeed displays prominent running indicator in header and bottom stream when active", async () => {
    const setup = await testRender(
      <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
        <box width="100%" height="100%">
          <EventFeed
            events={SAMPLE_EVENTS}
            seats={SAMPLE_SEATS}
            runningActivity={{
              spinner: "⠙",
              badge: "2号思考中",
              detail: "等待 2号（狼人） 进行「白天发言」...",
              elapsed: "7s",
            }}
            focused={false}
          />
        </box>
      </ThemeProvider>,
      { width: 100, height: 18 },
    );
    try {
      await setup.renderOnce();
      const frame = setup.captureCharFrame();
      expect(frame).toContain("⠙ 2号思考中 7s");
      expect(frame).toContain("⠙ 运行中");
      expect(frame).toContain("等待 2号（狼人） 进行「白天发言」...");
      expect(frame).toContain("(7s)");
    } finally {
      await setup.dispose();
    }
  });

  test("Lobby renders 上帝下凡 mode with seat selector and cycles modes cleanly", async () => {
    const patches: Array<Partial<TuiSettings>> = [];
    const setup = await testRender(
      <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
        <Lobby
          profiles={SAMPLE_PROFILES}
          settings={{
            ...DEFAULT_TUI_SETTINGS,
            mode: "god_human",
            humanSeat: 3,
          }}
          onUpdateSettings={(patch) => patches.push(patch)}
          onStartGame={() => {}}
          onOpenReplay={() => {}}
          onQuit={() => {}}
        />
      </ThemeProvider>,
      { width: 100, height: 30 },
    );
    try {
      await setup.renderOnce();
      const frame = setup.captureCharFrame();
      expect(frame).toContain("上帝下凡（全知参战）");
      expect(frame).toContain("下凡");
      expect(frame).toContain("玩家座位");
      expect(frame).toContain("3 号位");

      // Move to mode row (down once from preset) and cycle right -> god
      await act(async () => {
        setup.mockInput.pressArrow("down");
      });
      await act(async () => {
        setup.mockInput.pressArrow("right");
      });
      expect(patches[patches.length - 1]).toEqual({ mode: "god" });
    } finally {
      await setup.dispose();
    }
  });

  test("GameScreen in god_human mode reveals all roles while keeping human player controls", async () => {
    const config: GameLaunchConfig = {
      presetId: "6p-standard",
      mode: "god_human",
      humanSeat: 1,
      humanName: "玩家",
      profileId: "demo",
      saveReplay: false,
      seed: 42,
    };

    const setup = await testRender(
      <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
        <GameScreen
          config={config}
          profile={SAMPLE_PROFILES[0]!}
          messageWidth={76}
          messageAlign="left"
          scrollLines={3}
          sidebarPosition="left"
          sidebarWidth={34}
          sidebarSplitPercent={50}
          chatInputHeight={2}
          feedHeight={0}
          onExitToLobby={() => {}}
        />
      </ThemeProvider>,
      { width: 120, height: 32 },
    );
    try {
      await setup.renderOnce();
      const frame = setup.captureCharFrame();
      expect(frame).toContain("上帝下凡 1号");
      expect(frame).toContain("上帝下凡");
      expect(frame).toContain("你");
      expect(frame).toContain("狼人");
      expect(frame).toContain("预言家");
      expect(frame).toContain("女巫");
      expect(frame).toContain("村民");
      expect(frame).not.toContain("未知");
    } finally {
      await setup.dispose();
    }
  });

  test("InspectorPanel in dead_spectator mode reveals seat role while hiding AI thoughts", async () => {
    const godSeat: GodSeatInfo = {
      seat: 1,
      name: "DeepSeek-1",
      kind: "ai",
      alive: true,
      role: "werewolf",
      camp: "werewolves",
    };
    const events: GameEvent[] = [
      {
        seq: 1,
        day: 1,
        phase: "Night_WolfChat",
        timestamp: "2026-01-01T00:00:00.000Z",
        visibility: { scope: "god" },
        type: "player_thought",
        seat: 1,
        tool: "wolf_chat",
        thought: "这是绝密的AI内心独白",
      },
    ];

    const setup = await testRender(
      <ThemeProvider themeId="lupus" onChangeTheme={() => {}}>
        <InspectorPanel
          mode="dead_spectator"
          selectedSeat={1}
          godSeat={godSeat}
          events={events}
          liveThought="正在流式输出的绝密独白"
          focused={false}
        />
      </ThemeProvider>,
      { width: 42, height: 20 },
    );
    try {
      await setup.renderOnce();
      const frame = setup.captureCharFrame();
      expect(frame).toContain("座位档案");
      expect(frame).toContain("DeepSeek-1");
      expect(frame).toContain("狼人");
      expect(frame).toContain("狼人阵营");
      expect(frame).toContain("出局观战模式已隐藏 AI 内心独白");
      expect(frame).not.toContain("这是绝密的AI内心独白");
      expect(frame).not.toContain("正在流式输出的绝密独白");
    } finally {
      await setup.dispose();
    }
  });
});
