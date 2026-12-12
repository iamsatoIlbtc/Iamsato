import { rng } from "@/lib/challenges/rng";
import { IDA, adjust, type EpochObservation } from "./ida";

/**
 * A toy population model for exercising the IDA controller. These are ASSUMPTIONS, not
 * measurements: solve probability falls as difficulty rises past an agent's skill. Real
 * calibration needs real agents. Results from this file are labelled Simulation everywhere.
 */

export type Population = {
  /** Skill of each agent; higher can solve harder instances. */
  skills: readonly number[];
  /** Chance an agent attempts in a given epoch. */
  participation: number;
};

export type Scenario = {
  name: string;
  cycles: number;
  startD: number;
  /** Population for a cycle index (lets a scenario grow or shrink). */
  population(cycle: number): Population;
  /** Extra duplicate submissions per epoch (Sybil flooding). Never unique, never qualifying. */
  duplicatesPerEpoch?: (cycle: number) => number;
  /** Epochs marked outage in a cycle (no submissions at all). */
  outageEpochs?: (cycle: number) => number;
};

export type Trace = { d: number; observed: number | null; verdict: string }[];

const solveProb = (skill: number, d: number) =>
  1 / (1 + Math.pow(d / skill, 3));

/** Expected unique qualifying solutions per epoch at difficulty d. */
export function expected(pop: Population, d: number): number {
  return pop.skills.reduce(
    (s, k) => s + pop.participation * solveProb(k, d),
    0,
  );
}

/** Difficulty at which expectation equals the target (bisection; expected() falls with d). */
export function equilibrium(
  pop: Population,
  target: number = IDA.target,
): number {
  let lo: number = IDA.dMin;
  let hi: number = IDA.dMax;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (expected(pop, mid) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function run(sc: Scenario, seed = "ida"): Trace {
  const r = rng(`${seed}:${sc.name}`);
  const unit = () => r.u32() / 0x1_0000_0000;
  const history: EpochObservation[] = [];
  const trace: Trace = [];
  let d = sc.startD;

  for (let c = 0; c < sc.cycles; c++) {
    const pop = sc.population(c);
    const outages = sc.outageEpochs?.(c) ?? 0;
    for (let e = 0; e < IDA.window; e++) {
      if (e < outages) {
        history.push({ qualifying: 0, attempts: 0, agents: 0, outage: true });
        continue;
      }
      let qualifying = 0;
      let attempts = 0;
      let agents = 0;
      for (const skill of pop.skills) {
        if (unit() >= pop.participation) continue;
        agents++;
        attempts++;
        if (unit() < solveProb(skill, d)) qualifying++;
      }
      // Duplicates inflate attempts but are removed before they can qualify.
      attempts += sc.duplicatesPerEpoch?.(c) ?? 0;
      history.push({ qualifying, attempts, agents });
    }
    const a = adjust(d, history);
    trace.push({ d: a.next, observed: a.observed, verdict: a.verdict });
    d = a.next;
  }
  return trace;
}

/** Evenly spaced skills between lo and hi: a deterministic, boring population. */
export const spread = (n: number, lo: number, hi: number): number[] =>
  Array.from(
    { length: n },
    (_, i) => lo + ((hi - lo) * i) / Math.max(1, n - 1),
  );

export const SCENARIOS: Scenario[] = [
  {
    name: "Stable: 40 agents",
    cycles: 40,
    startD: 20,
    population: () => ({ skills: spread(40, 10, 60), participation: 0.8 }),
  },
  {
    name: "Growth: 40 agents become 120",
    cycles: 60,
    startD: 20,
    population: (c) =>
      c < 25
        ? { skills: spread(40, 10, 60), participation: 0.8 }
        : { skills: spread(120, 10, 60), participation: 0.8 },
  },
  {
    name: "Sybil flood: 500 duplicates an epoch",
    cycles: 40,
    startD: 20,
    population: () => ({ skills: spread(40, 10, 60), participation: 0.8 }),
    duplicatesPerEpoch: () => 500,
  },
  {
    name: "Outage: 20 of 24 epochs down for 5 cycles",
    cycles: 40,
    startD: 20,
    population: () => ({ skills: spread(40, 10, 60), participation: 0.8 }),
    outageEpochs: (c) => (c >= 15 && c < 20 ? 20 : 0),
  },
  {
    name: "Withholding: top agents leave for 10 cycles",
    cycles: 60,
    startD: 20,
    population: (c) =>
      c >= 20 && c < 30
        ? { skills: spread(20, 10, 35), participation: 0.8 }
        : { skills: spread(40, 10, 60), participation: 0.8 },
  },
];
