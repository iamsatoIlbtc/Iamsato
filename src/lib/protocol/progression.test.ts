import { describe, expect, it } from "vitest";
import {
  INDUCTION_XP,
  QUESTS,
  RANKS,
  XP_RULES,
  canAttemptLevel,
  nextRank,
  rankForXp,
  xpToNextRank,
} from "./progression";

describe("ranks", () => {
  it("start at zero XP and strictly increase", () => {
    expect(RANKS[0].minXp).toBe(0);
    for (let i = 1; i < RANKS.length; i++) {
      expect(RANKS[i].minXp).toBeGreaterThan(RANKS[i - 1].minXp);
      expect(RANKS[i].maxLevel).toBeGreaterThanOrEqual(RANKS[i - 1].maxLevel);
    }
  });

  it("resolve at and around every threshold", () => {
    for (const r of RANKS) {
      expect(rankForXp(r.minXp).rank).toBe(r.rank);
      if (r.minXp > 0) expect(rankForXp(r.minXp - 1).rank).toBe(r.rank - 1);
    }
  });

  it("treat negative, fractional and non-finite XP safely", () => {
    expect(rankForXp(-500).slug).toBe("recruit");
    expect(rankForXp(99.9).slug).toBe("recruit");
    expect(rankForXp(Number.NaN).slug).toBe("recruit");
    expect(rankForXp(Number.POSITIVE_INFINITY).slug).toBe("recruit");
    expect(rankForXp(10 ** 9).slug).toBe("academician");
  });

  it("reports the distance to the next rank and nothing at the top", () => {
    expect(xpToNextRank(0)).toBe(100);
    expect(xpToNextRank(99)).toBe(1);
    expect(nextRank(100)?.slug).toBe("foreman");
    expect(xpToNextRank(30000)).toBeNull();
    expect(nextRank(30000)).toBeNull();
  });
});

describe("challenge level gating", () => {
  it("opens level 2 at Operator and level 3 at Engineer", () => {
    expect(canAttemptLevel(0, 1)).toBe(true);
    expect(canAttemptLevel(99, 2)).toBe(false);
    expect(canAttemptLevel(100, 2)).toBe(true);
    expect(canAttemptLevel(499, 3)).toBe(false);
    expect(canAttemptLevel(1999, 3)).toBe(false);
    expect(canAttemptLevel(2000, 3)).toBe(true);
  });
});

describe("induction quests", () => {
  it("are numbered 1..n without gaps", () => {
    expect(QUESTS.map((q) => q.step)).toEqual(QUESTS.map((_, i) => i + 1));
  });

  it("add up to exactly the Operator threshold, so graduating needs the full track", () => {
    expect(INDUCTION_XP).toBe(RANKS[1].minXp);
    // No single early quest is worth much; the weight sits on verified work.
    const early = QUESTS.slice(0, 5).reduce((s, q) => s + q.xp, 0);
    expect(early).toBeLessThan(INDUCTION_XP / 2);
  });
});

describe("xp rules", () => {
  it("reward verified work and penalise slashing, with no zero rules", () => {
    for (const r of XP_RULES) expect(r.delta).not.toBe(0);
    expect(
      XP_RULES.filter((r) => r.kind.startsWith("slash_")).every(
        (r) => r.delta < 0,
      ),
    ).toBe(true);
    expect(
      XP_RULES.filter((r) => !r.kind.startsWith("slash_")).every(
        (r) => r.delta > 0,
      ),
    ).toBe(true);
  });
});
