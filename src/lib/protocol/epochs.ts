import { EPOCH_SECONDS, epochMaxReward } from "./emission";

/**
 * The epoch engine, as pure planning. PROPOSED design, testnet only.
 * Epoch n runs from genesis + n·EPOCH_SECONDS for EPOCH_SECONDS. The engine never backfills:
 * an epoch nobody ticked during simply has no row. It only closes overdue epochs and opens the
 * current one, so running it twice changes nothing.
 */

export type OpenEpoch = { epoch_number: number; ends_at: string };

export type EpochPlan = {
  close: number[];
  open: {
    epoch_number: number;
    starts_at: string;
    ends_at: string;
    status: "open" | "empty";
    challenge_slug: string | null;
    reward_cap: string;
  } | null;
};

export function epochAt(genesis: Date, now: Date): number | null {
  const ms = now.getTime() - genesis.getTime();
  if (ms < 0) return null;
  return Math.floor(ms / (EPOCH_SECONDS * 1000));
}

export function epochBounds(genesis: Date, n: number) {
  const start = genesis.getTime() + n * EPOCH_SECONDS * 1000;
  return {
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + EPOCH_SECONDS * 1000).toISOString(),
  };
}

/** Rotates through the published level 1 challenges, in slug order, one per epoch. */
export function challengeFor(
  n: number,
  pool: readonly string[],
): string | null {
  if (pool.length === 0) return null;
  const sorted = [...pool].sort();
  return sorted[n % sorted.length];
}

export function parseGenesis(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function planTick(input: {
  now: Date;
  genesis: Date;
  open: readonly OpenEpoch[];
  /** Whether a row already exists for the current epoch, in any status. */
  currentExists: (n: number) => boolean;
  pool: readonly string[];
}): EpochPlan {
  const { now, genesis } = input;
  const close = input.open
    .filter((e) => new Date(e.ends_at).getTime() <= now.getTime())
    .map((e) => e.epoch_number)
    .sort((a, b) => a - b);

  const n = epochAt(genesis, now);
  if (n === null || input.currentExists(n)) return { close, open: null };

  const challenge = challengeFor(n, input.pool);
  return {
    close,
    open: {
      epoch_number: n,
      ...epochBounds(genesis, n),
      // With nothing published the epoch is recorded as empty: no work, no reward.
      status: challenge ? "open" : "empty",
      challenge_slug: challenge,
      reward_cap: challenge ? epochMaxReward(BigInt(n)).toString() : "0",
    },
  };
}
