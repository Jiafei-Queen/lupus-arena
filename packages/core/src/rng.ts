/**
 * Pure, deterministic Mulberry32 PRNG.
 * Every operation returns the next uint32 state so GodState stays 100% immutable
 * and replayable/forkable from any snapshot.
 */

export function normalizeSeed(seed: number): number {
  return (seed >>> 0) || 0x6d2b79f5;
}

export function nextRandom(state: number): { value: number; nextState: number } {
  let t = (state + 0x6d2b79f5) | 0;
  const nextState = t >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function nextInt(
  state: number,
  maxExclusive: number,
): { value: number; nextState: number } {
  if (maxExclusive <= 0) {
    throw new RangeError(`maxExclusive must be positive, got ${maxExclusive}`);
  }
  const { value, nextState } = nextRandom(state);
  return { value: Math.floor(value * maxExclusive), nextState };
}

export function shuffle<T>(
  items: readonly T[],
  state: number,
): { items: T[]; nextState: number } {
  const result = [...items];
  let current = state;
  for (let i = result.length - 1; i > 0; i--) {
    const step = nextInt(current, i + 1);
    current = step.nextState;
    const j = step.value;
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }
  return { items: result, nextState: current };
}
