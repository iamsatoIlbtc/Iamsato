import { describe, expect, it } from "vitest";
import { questTrack, rankFor, rankProgress, type Quest, type Rank } from "./progression";

const R = (rank: number, min_xp: number): Rank => ({
  rank,
  slug: `r${rank}`,
  name: `Rank ${rank}`,
  min_xp,
  max_challenge_level: 1,
  description: "",
});
const RANKS = [R(2, 500), R(0, 0), R(1, 100)];

describe("rankFor", () => {
  it("picks the highest threshold reached, whatever the input order", () => {
    expect(rankFor(0, RANKS)?.rank).toBe(0);
    expect(rankFor(99, RANKS)?.rank).toBe(0);
    expect(rankFor(100, RANKS)?.rank).toBe(1);
    expect(rankFor(10_000, RANKS)?.rank).toBe(2);
    expect(rankFor(5, [])).toBeNull();
  });
});

describe("rankProgress", () => {
  it("shows the distance to the next rank", () => {
    const p = rankProgress(150, RANKS)!;
    expect(p.current.rank).toBe(1);
    expect(p.next?.rank).toBe(2);
    expect(p.xpToNext).toBe(350);
    expect(p.fraction).toBeCloseTo(50 / 400);
  });
  it("is full at the top rank", () => {
    expect(rankProgress(900, RANKS)).toMatchObject({ next: null, xpToNext: 0, fraction: 1 });
  });
});

describe("questTrack", () => {
  const Q = (step: number): Quest => ({
    slug: `q${step}`,
    step,
    title: `Quest ${step}`,
    description: "",
    xp_reward: 5,
    verified_by: "",
  });
  it("orders by step and marks only recorded completions", () => {
    const t = questTrack([Q(2), Q(1), Q(3)], new Map([["q1", "2026-12-12T00:00:00Z"]]));
    expect(t.map((q) => q.slug)).toEqual(["q1", "q2", "q3"]);
    expect(t.map((q) => q.done)).toEqual([true, false, false]);
    expect(t[0].completed_at).toBe("2026-12-12T00:00:00Z");
  });
});
