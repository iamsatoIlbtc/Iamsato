import { describe, expect, it } from "vitest";
import {
  MAX_RESULTS_PER_AGENT,
  TARGET_EPOCH_WEIGHT,
  agentEpochWeight,
  epochPayouts,
  resultWeight,
} from "./payout";

const POOL = 227_700_000_000_000_000_000n; // an arbitrary 18-decimal pool

describe("result weight", () => {
  it("scales with level and score, and a zero score is worth nothing", () => {
    expect(resultWeight({ level: 1, scoreBps: 10_000n })).toBe(10_000n);
    expect(resultWeight({ level: 3, scoreBps: 10_000n })).toBe(100_000n);
    expect(resultWeight({ level: 2, scoreBps: 5_000n })).toBe(15_000n);
    expect(resultWeight({ level: 3, scoreBps: 0n })).toBe(0n);
  });
  it("rejects scores outside 0..10000", () => {
    expect(() => resultWeight({ level: 1, scoreBps: -1n })).toThrow(RangeError);
    expect(() => resultWeight({ level: 1, scoreBps: 10_001n })).toThrow(
      RangeError,
    );
  });
});

describe("agent weight", () => {
  it("counts only the best results up to the cap", () => {
    const many = Array.from({ length: 20 }, () => ({
      level: 1 as const,
      scoreBps: 10_000n,
    }));
    expect(agentEpochWeight(many)).toBe(
      BigInt(MAX_RESULTS_PER_AGENT) * 10_000n,
    );
    const mixed = [
      { level: 1 as const, scoreBps: 10_000n },
      { level: 3 as const, scoreBps: 10_000n },
    ];
    expect(agentEpochWeight(mixed)).toBe(110_000n);
  });
  it("is zero for an agent with no results", () => {
    expect(agentEpochWeight([])).toBe(0n);
  });
});

describe("epoch payouts", () => {
  it("never issues more than the pool, in a busy or a quiet epoch", () => {
    for (const weights of [
      [TARGET_EPOCH_WEIGHT * 3n, TARGET_EPOCH_WEIGHT],
      [1_000n],
      [7n, 11n, 13n],
      [],
    ]) {
      const r = epochPayouts(
        POOL,
        weights.map((w, i) => ({ id: `a${i}`, weight: w })),
      );
      expect(r.issued).toBeLessThanOrEqual(POOL);
      expect(r.issued + r.unissued).toBe(POOL);
    }
  });

  it("splits a busy epoch in proportion to weight", () => {
    const r = epochPayouts(POOL, [
      { id: "a", weight: TARGET_EPOCH_WEIGHT * 3n },
      { id: "b", weight: TARGET_EPOCH_WEIGHT },
    ]);
    const a = r.payouts.find((p) => p.id === "a")!.amount;
    const b = r.payouts.find((p) => p.id === "b")!.amount;
    expect(a).toBe((POOL * 3n) / 4n);
    expect(b).toBe(POOL / 4n);
    expect(r.unissued).toBeLessThan(2n); // only rounding dust
  });

  it("pays a quiet epoch at the full-epoch rate and leaves the rest unissued", () => {
    const r = epochPayouts(POOL, [
      { id: "solo", weight: TARGET_EPOCH_WEIGHT / 10n },
    ]);
    expect(r.payouts[0].amount).toBe(POOL / 10n);
    expect(r.unissued).toBe(POOL - POOL / 10n);
  });

  it("issues nothing for an epoch with no verified work", () => {
    const r = epochPayouts(POOL, []);
    expect(r.issued).toBe(0n);
    expect(r.unissued).toBe(POOL);
  });

  it("skips zero-weight claims and rejects duplicates and bad input", () => {
    expect(epochPayouts(POOL, [{ id: "a", weight: 0n }]).payouts).toHaveLength(
      0,
    );
    expect(() =>
      epochPayouts(POOL, [
        { id: "a", weight: 1n },
        { id: "a", weight: 2n },
      ]),
    ).toThrow(RangeError);
    expect(() => epochPayouts(-1n, [])).toThrow(RangeError);
    expect(() => epochPayouts(POOL, [], 0n)).toThrow(RangeError);
    expect(() => epochPayouts(POOL, [{ id: "a", weight: -1n }])).toThrow(
      RangeError,
    );
  });

  it("gives splitting one result into many no advantage over the cap", () => {
    const whole = agentEpochWeight([{ level: 1, scoreBps: 10_000n }]);
    const split = agentEpochWeight(
      Array.from({ length: 50 }, () => ({
        level: 1 as const,
        scoreBps: 10_000n,
      })),
    );
    expect(split).toBeLessThanOrEqual(whole * BigInt(MAX_RESULTS_PER_AGENT));
  });
});
