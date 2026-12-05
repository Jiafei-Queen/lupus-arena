import type { PresetId, Role } from "@lupus/protocol";

export interface PresetConfig {
  id: PresetId;
  name: string;
  roles: Role[];
  winCondition: "side_elimination" | "side_or_parity";
  dayVoteRequireHalf: boolean;
  witchCanSelfSaveNight1: boolean;
  witchCanDoubleAct: boolean;
  night1HasLastWords: boolean;
  exileHasLastWords: boolean;
  maxWolfChatRounds: number;
}

export const PRESETS: Record<PresetId, PresetConfig> = {
  "6p-standard": {
    id: "6p-standard",
    name: "6人标准局 (预女)",
    roles: ["werewolf", "werewolf", "seer", "witch", "villager", "villager"],
    winCondition: "side_or_parity",
    dayVoteRequireHalf: true,
    witchCanSelfSaveNight1: true,
    witchCanDoubleAct: false,
    night1HasLastWords: true,
    exileHasLastWords: true,
    maxWolfChatRounds: 1,
  },
  "9p-standard": {
    id: "9p-standard",
    name: "9人标准局 (预女猎)",
    roles: [
      "werewolf",
      "werewolf",
      "werewolf",
      "seer",
      "witch",
      "hunter",
      "villager",
      "villager",
      "villager",
    ],
    winCondition: "side_elimination",
    dayVoteRequireHalf: true,
    witchCanSelfSaveNight1: true,
    witchCanDoubleAct: false,
    night1HasLastWords: true,
    exileHasLastWords: true,
    maxWolfChatRounds: 1,
  },
};
