import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IDA, adjust, trimmedMean, type EpochObservation } from "./ida";
import { SCENARIOS, equilibrium, expected, run, spread } from "./ida-sim";

const epochs = (
  n: number,
  over: Partial<EpochObservation> = {},
): EpochObservation[] =>
  Array.from({ length: n }, () => ({
    qualifying: 10,
    attempts: 12,
    agents: 8,
    ...over,
  }));

describe("adjust", () => {
  it("holds at the target", () => {
    expect(adjust(20, epochs(24))).toMatchObject({
      verdict: "hold",
      next: 20,
      multiplier: 1,
    });
  });
  it("raises by sqrt(ratio), capped at +25%", () => {
    expect(adjust(20, epochs(24, { qualifying: 14 })).next).toBeCloseTo(
      20 * Math.sqrt(1.4),
      5,
    );
    const big = adjust(20, epochs(24, { qualifying: 1000 }));
    expect(big.next).toBe(25);
    expect(big.verdict).toBe("raise");
  });
  it("lowers, capped at -20%, only with real failed effort when nobody qualifies", () => {
    expect(adjust(20, epochs(24, { qualifying: 0 })).next).toBe(16);
    const idle = adjust(
      20,
      epochs(24, { qualifying: 0, attempts: 0, agents: 0 }),
    );
    expect(idle).toMatchObject({ verdict: "freeze-no-evidence", next: 20 });
  });
  it("freezes without enough samples, and drops outage and backlog epochs", () => {
    expect(adjust(20, epochs(11)).verdict).toBe("freeze-insufficient-samples");
    const mixed = [
      ...epochs(11),
      ...epochs(8, { outage: true }),
      ...epochs(5, { backlog: true }),
    ];
    expect(adjust(20, mixed).verdict).toBe("freeze-insufficient-samples");
    expect(
      adjust(20, [...epochs(12), ...epochs(12, { outage: true })]).samples,
    ).toBe(12);
  });
  it("freezes on any manipulation flag in the window", () => {
    const h = epochs(24);
    h[3] = { ...h[3], suspectedManipulation: true };
    expect(adjust(20, h).verdict).toBe("freeze-manipulation");
  });
  it("ignores an old flag outside the window", () => {
    const h = [{ ...epochs(1)[0], suspectedManipulation: true }, ...epochs(24)];
    expect(adjust(20, h).verdict).toBe("hold");
  });
  it("stays inside the floor and ceiling", () => {
    expect(adjust(1, epochs(24, { qualifying: 0 })).next).toBe(1);
    expect(adjust(IDA.dMax, epochs(24, { qualifying: 1000 })).next).toBe(
      IDA.dMax,
    );
  });
  it("ignores moves inside the deadband", () => {
    expect(adjust(20, epochs(24, { qualifying: 10.8 })).verdict).toBe("hold");
  });
  it("trims outliers", () => {
    const v = [...Array(18).fill(10), 500, 500, 0, 0];
    expect(trimmedMean(v)).toBeLessThan(trimmedMean(v, 0) / 2);
    expect(trimmedMean([])).toBe(0);
  });
});

describe("simulations (toy population, assumptions only)", () => {
  const stable = SCENARIOS[0];
  const pop = stable.population(0);

  it("settles near the difficulty that yields the target", () => {
    const t = run(stable);
    const target = equilibrium(pop);
    expect(expected(pop, target)).toBeCloseTo(IDA.target, 3);
    const last = t.slice(-10).map((x) => x.d);
    for (const d of last)
      expect(Math.abs(d - target) / target).toBeLessThan(0.2);
  });
  it("never moves more than +25% or -20% in one step", () => {
    for (const sc of SCENARIOS) {
      let prev = sc.startD;
      for (const s of run(sc)) {
        expect(s.d / prev).toBeLessThanOrEqual(1.25 + 1e-6);
        expect(s.d / prev).toBeGreaterThanOrEqual(0.8 - 1e-6);
        prev = s.d;
      }
    }
  });
  it("does not oscillate once settled", () => {
    const t = run(stable).slice(-25);
    let flips = 0;
    for (let i = 2; i < t.length; i++)
      if (
        Math.sign(t[i].d - t[i - 1].d) * Math.sign(t[i - 1].d - t[i - 2].d) <
        0
      )
        flips++;
    expect(flips).toBeLessThanOrEqual(6);
  });
  it("rises when the population triples, toward the new equilibrium", () => {
    const g = SCENARIOS[1];
    const t = run(g);
    const before = equilibrium(g.population(0));
    const after = equilibrium(g.population(59));
    expect(after).toBeGreaterThan(before * 1.2);
    expect(t[59].d).toBeGreaterThan(t[24].d * 1.15);
  });
  it("is unmoved by Sybil duplicates", () => {
    const base = run(stable, "same");
    const flooded = run({ ...SCENARIOS[2], name: stable.name }, "same");
    expect(flooded.map((x) => x.d)).toEqual(base.map((x) => x.d));
  });
  it("freezes through an outage instead of treating it as failure", () => {
    const t = run(SCENARIOS[3]);
    for (let c = 15; c < 20; c++)
      expect(t[c].verdict).toBe("freeze-insufficient-samples");
    expect(t[19].d).toBe(t[14].d);
  });
  it("cannot tell withholding from low skill: D falls, then recovers (known weakness)", () => {
    const t = run(SCENARIOS[4]);
    expect(Math.min(...t.slice(20, 30).map((x) => x.d))).toBeLessThan(
      t[19].d * 0.85,
    );
    expect(Math.abs(t[59].d - t[19].d) / t[19].d).toBeLessThan(0.25);
  });
  it("is deterministic for a seed", () => {
    expect(run(stable, "a")).toEqual(run(stable, "a"));
    expect(spread(3, 0, 10)).toEqual([0, 5, 10]);
  });
});

describe("separation from emission", () => {
  it("imports nothing about rewards, supply or settlement", () => {
    for (const f of ["ida.ts", "ida-sim.ts"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src).not.toMatch(/from "\.\/(emission|payout)"/);
      expect(src).not.toMatch(/epochMaxReward|epochSplit/);
    }
  });
});
