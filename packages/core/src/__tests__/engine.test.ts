import { describe, expect, it } from "bun:test";
import type { Role } from "@lupus/protocol";
import {
  createGame,
  getFallbackAction,
  IllegalActionError,
  projectGodView,
  projectPlayerView,
  projectPublicView,
  step,
  validateAction,
  type PlayerSetup,
} from "../index.ts";

function makePlayers(count: number): PlayerSetup[] {
  return Array.from({ length: count }, (_, idx) => ({
    seat: idx + 1,
    name: `Player ${idx + 1}`,
    kind: "ai" as const,
  }));
}

describe("@lupus/core FSM & Rules", () => {
  it("is deterministic for the same seed and preserves immutability", () => {
    const g1 = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      seed: 42,
      timestamp: "2026-01-01T00:00:00.000Z",
    });
    const g2 = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      seed: 42,
      timestamp: "2026-01-01T00:00:00.000Z",
    });

    expect(g1.state.seats.map((s) => s.role)).toEqual(
      g2.state.seats.map((s) => s.role),
    );

    const prevEventCount = g1.state.events.length;
    const firstWolf = g1.pending!.actions[0]!.seat;
    const next = step(g1.state, {
      seat: firstWolf,
      action: { tool: "wolf_chat", message: "今晚刀3号" },
      thought: "3号看起来像神职",
    });

    expect(g1.state.events.length).toBe(prevEventCount);
    expect(next.state.events.length).toBeGreaterThan(prevEventCount);
  });

  it("runs a full 6p-standard game to villagers victory with night1 last words and exile", () => {
    // 1,2: werewolf, 3: seer, 4: witch, 5,6: villager
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 100,
    });

    expect(res.state.phase).toBe("Night_WolfChat");
    // Wolf chat (seat 1 then seat 2)
    res = step(res.state, {
      seat: 1,
      action: { tool: "wolf_chat", message: "刀5号" },
      thought: "先刀民",
    });
    res = step(res.state, {
      seat: 2,
      action: { tool: "wolf_chat", message: "同意刀5号" },
    });

    // Wolf kill (concurrent: 1 & 2)
    expect(res.state.phase).toBe("Night_WolfKill");
    expect(res.pending?.mode).toBe("concurrent");
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });

    // Seer checks seat 1 (werewolf)
    expect(res.state.phase).toBe("Night_Seer");
    res = step(res.state, { seat: 3, action: { tool: "seer_check", target: 1 } });
    const seerEvent = res.events.find((e) => e.type === "seer_checked");
    expect(seerEvent?.type === "seer_checked" && seerEvent.alignment).toBe(
      "werewolf",
    );

    // Witch poisons seat 2, does not save 5
    expect(res.state.phase).toBe("Night_Witch");
    res = step(res.state, {
      seat: 4,
      action: { tool: "witch_act", decision: "poison", target: 2 },
    });

    // Dawn: 2 and 5 both died on Night 1 -> Dawn_LastWords for 2 then 5
    expect(res.state.phase).toBe("Dawn_LastWords");
    expect(res.pending?.actions[0]?.seat).toBe(2);
    res = step(res.state, {
      seat: 2,
      action: { tool: "last_words", message: "我走了" },
    });
    expect(res.state.phase).toBe("Dawn_LastWords");
    expect(res.pending?.actions[0]?.seat).toBe(5);
    res = step(res.state, {
      seat: 5,
      action: { tool: "last_words", message: "好人加油" },
    });

    // Day 1 discuss: alive seats 1, 3, 4, 6
    expect(res.state.phase).toBe("Day_Discuss");
    for (const seat of [1, 3, 4, 6]) {
      expect(res.pending?.actions[0]?.seat).toBe(seat);
      res = step(res.state, {
        seat,
        action: { tool: "day_speak", message: `我是${seat}号` },
      });
    }

    // Day 1 vote: everyone votes out seat 1 (last wolf) -> GameOver immediately without Day_LastWords
    expect(res.state.phase).toBe("Day_Vote");
    res = step(res.state, { seat: 1, action: { tool: "cast_vote", target: 3 } });
    res = step(res.state, { seat: 3, action: { tool: "cast_vote", target: 1 } });
    res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: 1 } });
    res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: 1 } });

    // All wolves dead -> villagers win immediately (no last words)
    expect(res.state.phase).toBe("GameOver");
    expect(res.state.winner).toBe("villagers");
    expect(res.pending).toBeNull();
  });

  it("enforces witch self-save on Night 1 only and blocks self-save on Night 2", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 1,
    });

    // Night 1: wolves kill witch (seat 4)
    res = step(res.state, { seat: 1, action: { tool: "wolf_chat", message: "刀4" } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "好" } });
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 4 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 4 } });
    res = step(res.state, { seat: 3, action: { tool: "seer_check", target: 5 } });

    // Night 1 witch CAN self-save
    expect(res.pending?.actions[0]?.witchOptions?.canSave).toBe(true);
    // Suppose witch passes on Night 1 -> witch dies? Instead, let's test Night 1 self-save works:
    const saved = step(res.state, {
      seat: 4,
      action: { tool: "witch_act", decision: "save" },
    });
    expect(saved.state.phase).toBe("Day_Discuss");
    expect(saved.state.seats.find((s) => s.seat === 4)?.alive).toBe(true);
    expect(saved.state.witch.antidoteAvailable).toBe(false);

    // Now test Night 2 self-save disallowed (start fresh where wolves kill 5 on N1, witch passes, N2 wolves kill witch)
    let res2 = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 2,
    });
    res2 = step(res2.state, { seat: 1, action: { tool: "wolf_chat", message: "刀5" } });
    res2 = step(res2.state, { seat: 2, action: { tool: "wolf_chat", message: "刀5" } });
    res2 = step(res2.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
    res2 = step(res2.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });
    res2 = step(res2.state, { seat: 3, action: { tool: "seer_check", target: 1 } });
    res2 = step(res2.state, { seat: 4, action: { tool: "witch_act", decision: "pass" } });
    // Night 1 last words for 5
    res2 = step(res2.state, { seat: 5, action: { tool: "last_words", message: "遗言" } });
    // Day 1 discuss + all abstain -> peaceful day -> Night 2
    for (const seat of [1, 2, 3, 4, 6]) {
      res2 = step(res2.state, { seat, action: { tool: "day_speak", message: "过" } });
    }
    for (const seat of [1, 2, 3, 4, 6]) {
      res2 = step(res2.state, { seat, action: { tool: "cast_vote", target: null } });
    }

    expect(res2.state.day).toBe(2);
    // Night 2 wolves kill witch (seat 4)
    res2 = step(res2.state, { seat: 1, action: { tool: "wolf_chat", message: "刀4" } });
    res2 = step(res2.state, { seat: 2, action: { tool: "wolf_chat", message: "刀4" } });
    res2 = step(res2.state, { seat: 1, action: { tool: "wolf_kill", target: 4 } });
    res2 = step(res2.state, { seat: 2, action: { tool: "wolf_kill", target: 4 } });
    res2 = step(res2.state, { seat: 3, action: { tool: "seer_check", target: 2 } });

    expect(res2.state.phase).toBe("Night_Witch");
    expect(res2.pending?.actions[0]?.witchOptions?.canSave).toBe(false);
    const check = validateAction(res2.state, 4, {
      tool: "witch_act",
      decision: "save",
    });
    expect(check.ok).toBe(false);
  });

  it("handles 9p hunter shoot on wolf kill vs suppressed on witch poison", () => {
    // 1,2,3: werewolf, 4: seer, 5: witch, 6: hunter, 7,8,9: villager
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "hunter",
      "villager",
      "villager",
      "villager",
    ];

    // Case A: Hunter killed by wolves -> Dawn_Hunter triggers
    let resA = createGame({
      presetId: "9p-standard",
      players: makePlayers(9),
      fixedRoles,
      seed: 10,
    });
    for (const w of [1, 2, 3]) {
      resA = step(resA.state, { seat: w, action: { tool: "wolf_chat", message: "刀6" } });
    }
    for (const w of [1, 2, 3]) {
      resA = step(resA.state, { seat: w, action: { tool: "wolf_kill", target: 6 } });
    }
    resA = step(resA.state, { seat: 4, action: { tool: "seer_check", target: 1 } });
    resA = step(resA.state, { seat: 5, action: { tool: "witch_act", decision: "pass" } });

    expect(resA.state.phase).toBe("Dawn_Hunter");
    resA = step(resA.state, { seat: 6, action: { tool: "hunter_shoot", target: 1 } });
    expect(resA.state.seats.find((s) => s.seat === 1)?.alive).toBe(false);
    expect(resA.state.phase).toBe("Dawn_LastWords");
    expect(resA.pending?.actions[0]?.seat).toBe(6);

    // Case B: Hunter poisoned by witch -> NO Dawn_Hunter
    let resB = createGame({
      presetId: "9p-standard",
      players: makePlayers(9),
      fixedRoles,
      seed: 11,
    });
    for (const w of [1, 2, 3]) {
      resB = step(resB.state, { seat: w, action: { tool: "wolf_chat", message: "刀7" } });
    }
    for (const w of [1, 2, 3]) {
      resB = step(resB.state, { seat: w, action: { tool: "wolf_kill", target: 7 } });
    }
    resB = step(resB.state, { seat: 4, action: { tool: "seer_check", target: 1 } });
    resB = step(resB.state, {
      seat: 5,
      action: { tool: "witch_act", decision: "poison", target: 6 },
    });

    expect(resB.state.phase).toBe("Dawn_LastWords");
    expect(resB.state.seats.find((s) => s.seat === 6)?.alive).toBe(false);
  });

  it("handles PK tie-breaking and double-tie peaceful day", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 7,
    });

    // Night 1 peaceful (witch saves)
    res = step(res.state, { seat: 1, action: { tool: "wolf_chat", message: "刀5" } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "刀5" } });
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 3, action: { tool: "seer_check", target: 1 } });
    res = step(res.state, { seat: 4, action: { tool: "witch_act", decision: "save" } });

    for (const seat of [1, 2, 3, 4, 5, 6]) {
      res = step(res.state, { seat, action: { tool: "day_speak", message: "发言" } });
    }

    // Tie: seats 1 and 3 each get 2 votes
    res = step(res.state, { seat: 1, action: { tool: "cast_vote", target: 3 } });
    res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
    res = step(res.state, { seat: 3, action: { tool: "cast_vote", target: 1 } });
    res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: 1 } });
    res = step(res.state, { seat: 5, action: { tool: "cast_vote", target: null } });
    res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: null } });

    expect(res.state.phase).toBe("Day_PK_Discuss");
    res = step(res.state, { seat: 1, action: { tool: "day_speak", message: "PK1" } });
    res = step(res.state, { seat: 3, action: { tool: "day_speak", message: "PK3" } });

    expect(res.state.phase).toBe("Day_PK_Vote");
    // Only non-PK players (2, 4, 5, 6) vote
    expect(res.pending?.actions.map((a) => a.seat)).toEqual([2, 4, 5, 6]);

    // Tie again -> peaceful day -> Night 2
    res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
    res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: 1 } });
    res = step(res.state, { seat: 5, action: { tool: "cast_vote", target: null } });
    res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: null } });

    expect(res.state.day).toBe(2);
    expect(res.state.phase).toBe("Night_WolfChat");
  });

  it("enforces half-vote threshold for exile while sending ties to PK", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];

    const setupDay1Vote = (killTarget: number | null) => {
      let res = createGame({
        presetId: "6p-standard",
        players: makePlayers(6),
        fixedRoles,
        seed: 11,
      });
      res = step(res.state, { seat: 1, action: { tool: "wolf_chat", message: "刀5" } });
      res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "刀5" } });
      res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
      res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });
      res = step(res.state, { seat: 3, action: { tool: "seer_check", target: 1 } });
      if (killTarget === null) {
        res = step(res.state, { seat: 4, action: { tool: "witch_act", decision: "save" } });
        for (const seat of [1, 2, 3, 4, 5, 6]) {
          res = step(res.state, { seat, action: { tool: "day_speak", message: "发言" } });
        }
      } else {
        res = step(res.state, { seat: 4, action: { tool: "witch_act", decision: "pass" } });
        res = step(res.state, { seat: 5, action: { tool: "last_words", message: "遗言" } });
        for (const seat of [1, 2, 3, 4, 6]) {
          res = step(res.state, { seat, action: { tool: "day_speak", message: "发言" } });
        }
      }
      expect(res.state.phase).toBe("Day_Vote");
      return res;
    };

    // Case 1: 6 alive (required >= 3), unique top gets 2 votes -> peaceful day
    {
      let res = setupDay1Vote(null);
      res = step(res.state, { seat: 1, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 3, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: null } });
      res = step(res.state, { seat: 5, action: { tool: "cast_vote", target: null } });
      res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: null } });

      const voteResult = res.events.find((e) => e.type === "vote_result");
      expect(voteResult?.type).toBe("vote_result");
      if (voteResult?.type === "vote_result") {
        expect(voteResult.outcome).toBe("peaceful");
        expect(voteResult.requiredVotes).toBe(3);
      }
      expect(res.state.day).toBe(2);
      expect(res.state.phase).toBe("Night_WolfChat");
    }

    // Case 2: 6 alive, 3-3 tie -> PK (4 voters, required >= 2); 1 vote in PK -> peaceful
    {
      let res = setupDay1Vote(null);
      res = step(res.state, { seat: 1, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 5, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 3, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: 1 } });

      expect(res.state.phase).toBe("Day_PK_Discuss");
      res = step(res.state, { seat: 1, action: { tool: "day_speak", message: "PK1" } });
      res = step(res.state, { seat: 3, action: { tool: "day_speak", message: "PK3" } });
      expect(res.state.phase).toBe("Day_PK_Vote");

      // 4 voters (2, 4, 5, 6), required >= 2; only 1 vote -> peaceful
      res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: null } });
      res = step(res.state, { seat: 5, action: { tool: "cast_vote", target: null } });
      res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: null } });

      const pkResult = res.events.find((e) => e.type === "vote_result");
      if (pkResult?.type === "vote_result") {
        expect(pkResult.outcome).toBe("peaceful");
        expect(pkResult.requiredVotes).toBe(2);
      }
      expect(res.state.day).toBe(2);
      expect(res.state.phase).toBe("Night_WolfChat");
    }

    // Case 3: 6 alive (required >= 3), unique top gets exactly 3 votes -> exiled
    {
      let res = setupDay1Vote(null);
      res = step(res.state, { seat: 1, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 3, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 5, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: null } });

      const voteResult = res.events.find((e) => e.type === "vote_result");
      if (voteResult?.type === "vote_result") {
        expect(voteResult.outcome).toBe("exile");
        expect(voteResult.exiledSeat).toBe(1);
        expect(voteResult.requiredVotes).toBe(3);
      }
      expect(res.state.phase).toBe("Day_LastWords");
    }

    // Case 4: 5 alive (required >= 3), unique top gets 2 votes -> peaceful day
    {
      let res = setupDay1Vote(5);
      res = step(res.state, { seat: 1, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 2, action: { tool: "cast_vote", target: 3 } });
      res = step(res.state, { seat: 3, action: { tool: "cast_vote", target: 1 } });
      res = step(res.state, { seat: 4, action: { tool: "cast_vote", target: 2 } });
      res = step(res.state, { seat: 6, action: { tool: "cast_vote", target: 4 } });

      const voteResult = res.events.find((e) => e.type === "vote_result");
      if (voteResult?.type === "vote_result") {
        expect(voteResult.outcome).toBe("peaceful");
        expect(voteResult.requiredVotes).toBe(3);
      }
      expect(res.state.day).toBe(2);
      expect(res.state.phase).toBe("Night_WolfChat");
    }
  });

  it("strictly enforces view projection and information isolation", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 99,
    });

    res = step(res.state, {
      seat: 1,
      action: { tool: "wolf_chat", message: "狼队机密消息" },
      thought: "1号狼人的私有想法",
    });

    const villagerView = projectPlayerView(res.state, 5);
    const wolf2View = projectPlayerView(res.state, 2);
    const publicView = projectPublicView(res.state);
    const godView = projectGodView(res.state);

    // Night sub-phase is masked to "Night" for non-god views
    expect(villagerView.phase).toBe("Night");
    expect(publicView.phase).toBe("Night");
    expect(godView.phase).toBe("Night_WolfChat");

    // Villager cannot see wolf_chat or seat 1's thought or seat 1's role
    expect(villagerView.events.some((e) => e.type === "wolf_chat")).toBe(false);
    expect(villagerView.events.some((e) => e.type === "player_thought")).toBe(false);
    expect(villagerView.self.role).toBe("villager");
    expect(villagerView.self.wolfTeammates).toBeUndefined();

    // Wolf 2 sees wolf_chat and teammate [1], but NOT wolf 1's private thought
    expect(wolf2View.events.some((e) => e.type === "wolf_chat")).toBe(true);
    expect(wolf2View.events.some((e) => e.type === "player_thought")).toBe(false);
    expect(wolf2View.self.wolfTeammates).toEqual([1]);

    // God sees everything
    expect(godView.events.some((e) => e.type === "wolf_chat")).toBe(true);
    expect(godView.events.some((e) => e.type === "player_thought")).toBe(true);
    expect(godView.seats[0]?.role).toBe("werewolf");
  });

  it("rejects illegal actions and provides valid fallback actions", () => {
    const res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles: ["werewolf", "werewolf", "seer", "witch", "villager", "villager"],
      seed: 3,
    });

    // Wrong seat
    expect(() =>
      step(res.state, {
        seat: 5,
        action: { tool: "wolf_chat", message: "hack" },
      }),
    ).toThrow(IllegalActionError);

    // Fallback action is always valid
    const pendingSeat = res.pending!.actions[0]!.seat;
    const fb = getFallbackAction(res.state, pendingSeat);
    expect(validateAction(res.state, pendingSeat, fb).ok).toBe(true);
  });

  it("supports multi-message turns (batched messages and explicit done/pass-mic)", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 42,
    });

    // Finish Night 1 quickly (witch saves -> Day_Discuss starts at seat 1)
    res = step(res.state, { seat: 1, action: { tool: "wolf_chat", messages: ["刀5", "明天装民"] } });
    expect(res.events.filter((e) => e.type === "wolf_chat").length).toBe(2);
    expect(res.pending?.actions[0]?.seat).toBe(2);

    res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "好" } });
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 3, action: { tool: "seer_check", target: 1 } });
    res = step(res.state, { seat: 4, action: { tool: "witch_act", decision: "save" } });
    expect(res.state.phase).toBe("Day_Discuss");
    expect(res.pending?.actions[0]?.seat).toBe(1);
    expect(res.pending?.actions[0]?.turnMessageCount).toBe(0);

    // Cannot pass with empty message before speaking
    expect(
      validateAction(res.state, 1, { tool: "day_speak", done: true }).ok,
    ).toBe(false);

    // Seat 1 sends 2 messages with done: false (stays on seat 1), then passes with done: true
    res = step(res.state, {
      seat: 1,
      action: { tool: "day_speak", message: "我平民", done: false },
    });
    expect(res.pending?.actions[0]?.seat).toBe(1);
    expect(res.pending?.actions[0]?.turnMessageCount).toBe(1);

    res = step(res.state, {
      seat: 1,
      action: { tool: "day_speak", message: "平安夜女巫救人了吧", done: false },
    });
    expect(res.pending?.actions[0]?.seat).toBe(1);
    expect(res.pending?.actions[0]?.turnMessageCount).toBe(2);

    // Explicit empty pass-mic advances turn to seat 2 without emitting extra speech
    res = step(res.state, {
      seat: 1,
      action: { tool: "day_speak", done: true },
    });
    expect(res.events.filter((e) => e.type === "day_speech").length).toBe(0);
    expect(res.pending?.actions[0]?.seat).toBe(2);
    expect(res.pending?.actions[0]?.turnMessageCount).toBe(0);

    // Seat 2 emits batched messages in one step and advances to seat 3
    res = step(res.state, {
      seat: 2,
      action: { tool: "day_speak", messages: ["我也是民", "先听3号发言"] },
    });
    const speeches = res.events.filter((e) => e.type === "day_speech");
    expect(speeches.length).toBe(2);
    expect(res.pending?.actions[0]?.seat).toBe(3);
  });

  it("skips Night_WolfChat when only one wolf remains alive", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 55,
    });

    // Night 1: 2 wolves alive -> Night_WolfChat
    expect(res.state.phase).toBe("Night_WolfChat");
    res = step(res.state, { seat: 1, action: { tool: "wolf_chat", message: "刀5" } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "好" } });
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 3, action: { tool: "seer_check", target: 1 } });
    // Witch saves 5 so all 6 are alive on Day 1
    res = step(res.state, { seat: 4, action: { tool: "witch_act", decision: "save" } });

    for (const seat of [1, 2, 3, 4, 5, 6]) {
      res = step(res.state, { seat, action: { tool: "day_speak", message: "过" } });
    }
    // Exile wolf seat 1 (seat 2 wolf is still alive -> game continues)
    for (const seat of [1, 2, 3, 4, 5, 6]) {
      res = step(res.state, {
        seat,
        action: { tool: "cast_vote", target: seat === 1 ? 3 : 1 },
      });
    }
    expect(res.state.phase).toBe("Day_LastWords");
    res = step(res.state, { seat: 1, action: { tool: "last_words", message: "遗言" } });

    // Night 2: only wolf seat 2 remains -> skips Night_WolfChat directly to Night_WolfKill
    expect(res.state.day).toBe(2);
    expect(res.state.phase).toBe("Night_WolfKill");
    expect(res.pending?.actions.map((a) => a.seat)).toEqual([2]);
  });

  it("reveals roles and non-thought events to eliminated players only after post-death actions finish", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "6p-standard",
      players: makePlayers(6),
      fixedRoles,
      seed: 77,
    });

    // Night 1: wolves kill seat 5 (villager); witch passes so seat 5 dies on Night 1 with last words
    res = step(res.state, {
      seat: 1,
      action: { tool: "wolf_chat", message: "刀5号" },
      thought: "1号狼人的私有内心独白",
    });
    res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "同意" } });
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 5 } });
    res = step(res.state, {
      seat: 3,
      action: { tool: "seer_check", target: 1 },
      thought: "3号预言家的私有内心独白",
    });
    res = step(res.state, { seat: 4, action: { tool: "witch_act", decision: "pass" } });

    // During Dawn_LastWords, seat 5 is dead but still owes last words -> NOT deadSpectator yet
    expect(res.state.phase).toBe("Dawn_LastWords");
    const duringLastWords = projectPlayerView(res.state, 5);
    expect(duringLastWords.self.alive).toBe(false);
    expect(duringLastWords.deadSpectator).toBeUndefined();
    expect("role" in duringLastWords.seats[0]!).toBe(false);
    expect(duringLastWords.events.some((e) => e.type === "wolf_chat")).toBe(false);
    expect(duringLastWords.events.some((e) => e.type === "seer_checked")).toBe(false);
    expect(duringLastWords.events.some((e) => e.type === "player_thought")).toBe(false);

    // After seat 5 finishes last words -> deadSpectator unlocks roles & night events, but hides player_thought
    res = step(res.state, {
      seat: 5,
      action: { tool: "last_words", message: "我是平民，遗言完毕。" },
    });
    expect(res.state.phase).toBe("Day_Discuss");

    const deadView = projectPlayerView(res.state, 5);
    expect(deadView.deadSpectator).toBe(true);
    expect(
      deadView.seats.map((s) => ("role" in s ? s.role : undefined)),
    ).toEqual(fixedRoles);
    expect(deadView.events.some((e) => e.type === "wolf_chat")).toBe(true);
    expect(deadView.events.some((e) => e.type === "seer_checked")).toBe(true);
    expect(deadView.events.some((e) => e.type === "witch_notified")).toBe(true);
    expect(deadView.events.some((e) => e.type === "player_thought")).toBe(false);

    // Alive villager (seat 6) still has restricted player view
    const aliveView = projectPlayerView(res.state, 6);
    expect(aliveView.deadSpectator).toBeUndefined();
    expect("role" in aliveView.seats[0]!).toBe(false);
    expect(aliveView.events.some((e) => e.type === "wolf_chat")).toBe(false);
  });

  it("keeps hunter restricted during both last words and hunter shoot before unlocking deadSpectator", () => {
    const fixedRoles: Role[] = [
      "werewolf",
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "hunter",
      "villager",
      "villager",
      "villager",
    ];
    let res = createGame({
      presetId: "9p-standard",
      players: makePlayers(9),
      fixedRoles,
      seed: 88,
    });

    // Night 1: wolves kill seat 7, witch saves -> all 9 alive on Day 1
    res = step(res.state, { seat: 1, action: { tool: "wolf_chat", message: "刀7" } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_chat", message: "好" } });
    res = step(res.state, { seat: 3, action: { tool: "wolf_chat", message: "行" } });
    res = step(res.state, { seat: 1, action: { tool: "wolf_kill", target: 7 } });
    res = step(res.state, { seat: 2, action: { tool: "wolf_kill", target: 7 } });
    res = step(res.state, { seat: 3, action: { tool: "wolf_kill", target: 7 } });
    res = step(res.state, { seat: 4, action: { tool: "seer_check", target: 1 } });
    res = step(res.state, { seat: 5, action: { tool: "witch_act", decision: "save" } });

    // Day 1 discuss + exile hunter (seat 6)
    for (const seat of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      res = step(res.state, { seat, action: { tool: "day_speak", message: "过" } });
    }
    for (const seat of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      res = step(res.state, {
        seat,
        action: { tool: "cast_vote", target: seat === 6 ? 1 : 6 },
      });
    }

    // Day_LastWords: hunter is dead, owes last words + shoot -> NOT unlocked
    expect(res.state.phase).toBe("Day_LastWords");
    const duringHunterLastWords = projectPlayerView(res.state, 6);
    expect(duringHunterLastWords.deadSpectator).toBeUndefined();
    expect("role" in duringHunterLastWords.seats[0]!).toBe(false);

    // Finish last words -> Day_Hunter: still owes hunter_shoot -> NOT unlocked
    res = step(res.state, { seat: 6, action: { tool: "last_words", message: "我是猎人" } });
    expect(res.state.phase).toBe("Day_Hunter");
    const duringHunterShoot = projectPlayerView(res.state, 6);
    expect(duringHunterShoot.deadSpectator).toBeUndefined();
    expect("role" in duringHunterShoot.seats[0]!).toBe(false);

    // Hunter passes shoot -> enters Night 2 -> hunter is now deadSpectator and sees true night sub-phase + roles
    res = step(res.state, { seat: 6, action: { tool: "hunter_shoot", target: null } });
    expect(res.state.phase).toBe("Night_WolfChat");
    const afterHunterShoot = projectPlayerView(res.state, 6);
    expect(afterHunterShoot.deadSpectator).toBe(true);
    expect(afterHunterShoot.phase).toBe("Night_WolfChat");
    expect(
      afterHunterShoot.seats.map((s) => ("role" in s ? s.role : undefined)),
    ).toEqual(fixedRoles);
    expect(afterHunterShoot.events.some((e) => e.type === "wolf_chat")).toBe(true);
    expect(afterHunterShoot.events.some((e) => e.type === "player_thought")).toBe(false);
  });
});
