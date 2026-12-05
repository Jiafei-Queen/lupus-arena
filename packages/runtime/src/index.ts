import type { PlayerDecision, SeatId } from "@lupus/protocol";

export interface PlayerController {
  readonly seat: SeatId;
  readonly kind: "ai" | "human";
  readonly label: string;
  decide(): Promise<PlayerDecision>;
}
