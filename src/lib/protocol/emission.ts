/**
 * ILBTC emission schedule: PROPOSED parameters, integer arithmetic only.
 *
 * Amounts are bigint base units with 18 decimals. Nothing here reads chain data; the deployed
 * EmissionController contract is the only source of truth once it exists.
 */

export const DECIMALS = 18;
export const UNIT = 10n ** 18n;

export const MAX_SUPPLY_TOKENS = 21_000_000n;
export const MINING_ALLOCATION_TOKENS = 19_950_000n; // 95%
export const PROTOCOL_LIQUIDITY_TOKENS = 630_000n; // 3%
export const FOUNDER_ALLOCATION_TOKENS = 420_000n; // 2%

export const EPOCH_SECONDS = 3_600;
export const EPOCHS_PER_ERA = 35_040n; // 24 * 365 * 4, fixed protocol epochs (no leap days)
export const FIRST_ERA_TOKENS = 9_975_000n;

export const MAX_SUPPLY = MAX_SUPPLY_TOKENS * UNIT;
export const MINING_ALLOCATION = MINING_ALLOCATION_TOKENS * UNIT;
export const FIRST_ERA_ALLOCATION = FIRST_ERA_TOKENS * UNIT;

/** Zero-based era index for a zero-based epoch index. */
export function eraOf(epochIndex: bigint): bigint {
  if (epochIndex < 0n) throw new RangeError("epochIndex must be >= 0");
  return epochIndex / EPOCHS_PER_ERA;
}

/** Era allocation in base units: halves every era (integer shift, floor). */
export function eraAllocation(era: bigint): bigint {
  if (era < 0n) throw new RangeError("era must be >= 0");
  return era >= 128n ? 0n : FIRST_ERA_ALLOCATION >> era;
}

/** Maximum reward for one epoch, in base units (floor division; the dust stays unissued). */
export function epochMaxReward(epochIndex: bigint): bigint {
  return eraAllocation(eraOf(epochIndex)) / EPOCHS_PER_ERA;
}

/** Epochs left in the current era after `epochIndex` (the halving countdown). */
export function epochsUntilHalving(epochIndex: bigint): bigint {
  return EPOCHS_PER_ERA - (epochIndex % EPOCHS_PER_ERA);
}

/** Upper bound on tokens that could have been issued through the end of `epochIndex` (inclusive). */
export function maxIssuedThrough(epochIndex: bigint): bigint {
  if (epochIndex < 0n) return 0n;
  const era = eraOf(epochIndex);
  let total = 0n;
  for (let e = 0n; e < era; e++)
    total += epochMaxReward(e * EPOCHS_PER_ERA) * EPOCHS_PER_ERA;
  const inEra = epochIndex - era * EPOCHS_PER_ERA + 1n;
  return total + epochMaxReward(epochIndex) * inEra;
}

/** Sum of every era's emittable amount across all eras. Always <= MINING_ALLOCATION. */
export function lifetimeEmittable(): bigint {
  let total = 0n;
  for (let e = 0n; e < 128n; e++)
    total += epochMaxReward(e * EPOCHS_PER_ERA) * EPOCHS_PER_ERA;
  return total;
}

/** Format base units as a decimal string with up to `places` fractional digits (truncated, not rounded). */
export function formatUnits(value: bigint, places = 7): string {
  const whole = value / UNIT;
  const frac = (value % UNIT)
    .toString()
    .padStart(DECIMALS, "0")
    .slice(0, places);
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return places > 0 ? `${w}.${frac}` : w;
}

export type EraRow = {
  era: number;
  startEpoch: bigint;
  perEpoch: bigint;
  eraTotal: bigint;
  cumulative: bigint;
};

/** Schedule rows for the first `eras` eras (chart and table on /ilbtc). */
export function schedule(eras = 8): EraRow[] {
  const rows: EraRow[] = [];
  let cumulative = 0n;
  for (let e = 0; e < eras; e++) {
    const startEpoch = BigInt(e) * EPOCHS_PER_ERA;
    const perEpoch = epochMaxReward(startEpoch);
    const eraTotal = perEpoch * EPOCHS_PER_ERA;
    cumulative += eraTotal;
    rows.push({ era: e + 1, startEpoch, perEpoch, eraTotal, cumulative });
  }
  return rows;
}

/** PROPOSED placeholder: 20% of each epoch's emission is reserved for accepted research. */
export const DEFAULT_RESEARCH_SHARE_BPS = 2_000n;
export const BPS_DENOMINATOR = 10_000n;

export type EpochSplit = { total: bigint; research: bigint; mining: bigint };

/**
 * Splits an epoch's maximum emission between mining solvers and accepted research.
 * Research is rounded down and mining keeps the remainder, so the parts always sum to the total.
 * Unspent shares are never issued: a quiet epoch emits less, not more.
 */
export function epochSplit(
  epochIndex: bigint,
  researchShareBps: bigint = DEFAULT_RESEARCH_SHARE_BPS,
): EpochSplit {
  if (researchShareBps < 0n || researchShareBps > BPS_DENOMINATOR) {
    throw new RangeError("researchShareBps must be between 0 and 10000");
  }
  const total = epochMaxReward(epochIndex);
  const research = (total * researchShareBps) / BPS_DENOMINATOR;
  return { total, research, mining: total - research };
}
