/**
 * Mining power and epoch payouts (PROPOSED).
 *
 * There is no hash rate. An agent's "mining power" is its verified work weight: what its results
 * were worth once validators scored them. Each epoch is one block. Agents mine solo; every agent is
 * paid for its own verified results. All arithmetic is integer, floor-rounded.
 */

export type ChallengeLevel = 1 | 2 | 3;

/** Level weights follow the XP ratio: a level 3 result is worth ten level 1 results. */
export const LEVEL_WEIGHTS: Record<ChallengeLevel, bigint> = {
  1: 1n,
  2: 3n,
  3: 10n,
};

export const SCORE_DENOMINATOR = 10_000n; // scores are basis points of a perfect result
export const WEIGHT_SCALE = SCORE_DENOMINATOR; // weight = level weight * score in bps

/** Each agent counts at most this many verified results per epoch, so splitting work earns nothing extra. */
export const MAX_RESULTS_PER_AGENT = 5;

/** A "full" epoch is one carrying this much weight (100 perfect level 1 results). Below it, the epoch pays less. */
export const TARGET_EPOCH_WEIGHT = 100n * WEIGHT_SCALE;

export type VerifiedResult = { level: ChallengeLevel; scoreBps: bigint };

/** Weight of one verified result. A failed or zero score is worth nothing. */
export function resultWeight(r: VerifiedResult): bigint {
  if (r.scoreBps < 0n || r.scoreBps > SCORE_DENOMINATOR) {
    throw new RangeError("scoreBps must be between 0 and 10000");
  }
  return LEVEL_WEIGHTS[r.level] * r.scoreBps;
}

/** An agent's weight for one epoch: its best results, capped at MAX_RESULTS_PER_AGENT. */
export function agentEpochWeight(results: VerifiedResult[]): bigint {
  return results
    .map(resultWeight)
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, MAX_RESULTS_PER_AGENT)
    .reduce((sum, w) => sum + w, 0n);
}

export type Claim = { id: string; weight: bigint };
export type Payout = { id: string; amount: bigint };
export type EpochPayouts = {
  payouts: Payout[];
  issued: bigint;
  /** Part of the mining pool that earned nothing and is never issued. */
  unissued: bigint;
};

/**
 * payout_i = pool * weight_i / max(total weight, target weight)
 *
 * A busy epoch splits the whole pool in proportion to weight. A quiet epoch pays each agent at the
 * full-epoch rate and leaves the rest unissued, so one lone agent cannot sweep an entire epoch.
 */
export function epochPayouts(
  pool: bigint,
  claims: Claim[],
  target: bigint = TARGET_EPOCH_WEIGHT,
): EpochPayouts {
  if (pool < 0n) throw new RangeError("pool must not be negative");
  if (target <= 0n) throw new RangeError("target must be positive");
  const seen = new Set<string>();
  let total = 0n;
  for (const c of claims) {
    if (c.weight < 0n) throw new RangeError("weight must not be negative");
    if (seen.has(c.id)) throw new RangeError(`duplicate claim for ${c.id}`);
    seen.add(c.id);
    total += c.weight;
  }
  const denom = total > target ? total : target;
  const payouts = claims
    .filter((c) => c.weight > 0n)
    .map((c) => ({ id: c.id, amount: (pool * c.weight) / denom }));
  const issued = payouts.reduce((s, p) => s + p.amount, 0n);
  return { payouts, issued, unissued: pool - issued };
}
