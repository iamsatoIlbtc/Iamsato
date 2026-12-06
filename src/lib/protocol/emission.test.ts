import { describe, expect, it } from "vitest";
import {
  EPOCHS_PER_ERA,
  FIRST_ERA_ALLOCATION,
  MAX_SUPPLY,
  MINING_ALLOCATION,
  UNIT,
  epochMaxReward,
  epochsUntilHalving,
  eraAllocation,
  eraOf,
  formatUnits,
  lifetimeEmittable,
  maxIssuedThrough,
  schedule,
  BPS_DENOMINATOR,
  DEFAULT_RESEARCH_SHARE_BPS,
  epochSplit,
} from "./emission";

describe("emission schedule (proposed parameters)", () => {
  it("allocations sum to the 21,000,000 cap", () => {
    expect(MINING_ALLOCATION + 630_000n * UNIT + 420_000n * UNIT).toBe(
      MAX_SUPPLY,
    );
  });

  it("has 35,040 hourly epochs per four-year era", () => {
    expect(EPOCHS_PER_ERA).toBe(24n * 365n * 4n);
  });

  it("first era is half of the mining allocation", () => {
    expect(FIRST_ERA_ALLOCATION * 2n).toBe(MINING_ALLOCATION);
  });

  it("initial per-epoch maximum is about 284.6746575 ILBTC", () => {
    expect(formatUnits(epochMaxReward(0n), 7)).toBe("284.6746575");
  });

  it("halves exactly at era boundaries", () => {
    const last = EPOCHS_PER_ERA - 1n;
    expect(eraOf(last)).toBe(0n);
    expect(eraOf(EPOCHS_PER_ERA)).toBe(1n);
    expect(eraAllocation(1n) * 2n).toBe(eraAllocation(0n));
    expect(epochMaxReward(EPOCHS_PER_ERA) * 2n).toBeLessThanOrEqual(
      epochMaxReward(0n),
    );
    expect(epochMaxReward(EPOCHS_PER_ERA) * 2n + 1n).toBeGreaterThanOrEqual(
      epochMaxReward(0n) - 1n,
    );
  });

  it("never emits more than the mining allocation across all eras", () => {
    const total = lifetimeEmittable();
    expect(total).toBeLessThanOrEqual(MINING_ALLOCATION);
    expect(MINING_ALLOCATION - total).toBeLessThan(EPOCHS_PER_ERA * 128n * 2n);
  });

  it("counts the halving countdown", () => {
    expect(epochsUntilHalving(0n)).toBe(EPOCHS_PER_ERA);
    expect(epochsUntilHalving(EPOCHS_PER_ERA - 1n)).toBe(1n);
    expect(epochsUntilHalving(EPOCHS_PER_ERA)).toBe(EPOCHS_PER_ERA);
  });

  it("cumulative bound is monotonic and capped", () => {
    const a = maxIssuedThrough(0n);
    const b = maxIssuedThrough(10n);
    const c = maxIssuedThrough(EPOCHS_PER_ERA * 3n);
    expect(a).toBe(epochMaxReward(0n));
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(c).toBeLessThanOrEqual(MINING_ALLOCATION);
  });

  it("rejects negative indexes and floors dust instead of rounding up", () => {
    expect(() => eraOf(-1n)).toThrow(RangeError);
    expect(epochMaxReward(0n) * EPOCHS_PER_ERA).toBeLessThanOrEqual(
      FIRST_ERA_ALLOCATION,
    );
  });

  it("schedule rows accumulate", () => {
    const rows = schedule(4);
    expect(rows).toHaveLength(4);
    expect(rows[3].cumulative).toBe(rows.reduce((s, r) => s + r.eraTotal, 0n));
  });
});

describe("epochSplit (research share)", () => {
  it("always sums to the epoch maximum, at the default and at the extremes", () => {
    for (const bps of [
      0n,
      1n,
      DEFAULT_RESEARCH_SHARE_BPS,
      3_333n,
      9_999n,
      BPS_DENOMINATOR,
    ]) {
      for (const epoch of [0n, 1n, 35_039n, 35_040n, 70_080n]) {
        const sp = epochSplit(epoch, bps);
        expect(sp.research + sp.mining).toBe(sp.total);
        expect(sp.research).toBeGreaterThanOrEqual(0n);
        expect(sp.mining).toBeGreaterThanOrEqual(0n);
      }
    }
  });

  it("gives research 20% of the first era's epoch by default (floored)", () => {
    const sp = epochSplit(0n);
    expect(sp.research).toBe((sp.total * 2_000n) / 10_000n);
  });

  it("rejects shares outside 0..10000 basis points", () => {
    expect(() => epochSplit(0n, -1n)).toThrow(RangeError);
    expect(() => epochSplit(0n, 10_001n)).toThrow(RangeError);
  });

  it("never lets the research share push lifetime issuance past the mining allocation", () => {
    let issuable = 0n;
    for (let era = 0n; era < 128n; era++) {
      const sp = epochSplit(era * 35_040n, 10_000n);
      issuable += (sp.research + sp.mining) * 35_040n;
    }
    expect(issuable).toBeLessThanOrEqual(19_950_000n * 10n ** 18n);
  });
});
