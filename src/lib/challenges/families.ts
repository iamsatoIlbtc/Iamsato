import { z } from "zod";
import type { Rng } from "./rng";

/**
 * Level 1 challenges: deterministic, public validators, no hidden data.
 * Each family turns a seed into a problem instance and scores a solution from 0 to 1.
 * 1 means provably optimal. 0 means invalid or no value. Nothing here is a reward; it is a score.
 */

export type Score = {
  valid: boolean;
  score: number;
  optimal: number;
  reason?: string;
};

export type Family = {
  slug: string;
  title: string;
  category: string;
  difficulty: "easy" | "medium";
  summary: string;
  solutionFormat: string;
  generate(r: Rng): { instance: unknown; statement: string };
  evaluate(instance: never, solution: unknown): Score;
};

const bad = (reason: string, optimal = 0): Score => ({
  valid: false,
  score: 0,
  optimal,
  reason,
});

const indices = (n: number) =>
  z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(n - 1),
    )
    .max(n);

// ---------------------------------------------------------------- knapsack (Logistics)
type Knapsack = {
  capacity: number;
  items: { weight: number; value: number }[];
};

function knapsackOptimum(k: Knapsack): number {
  const best = new Array<number>(k.capacity + 1).fill(0);
  for (const it of k.items)
    for (let c = k.capacity; c >= it.weight; c--)
      best[c] = Math.max(best[c], best[c - it.weight] + it.value);
  return best[k.capacity];
}

const knapsack: Family = {
  slug: "cargo-loading",
  title: "Cargo loading",
  category: "Logistics",
  difficulty: "easy",
  summary:
    "Pick the crates that fit the hold and carry the most value. Weights and values are given.",
  solutionFormat: '{ "items": [indices of the crates to load] }',
  generate(r) {
    const items = Array.from({ length: 14 }, () => ({
      weight: r.int(2, 30),
      value: r.int(5, 60),
    }));
    const capacity = Math.floor(items.reduce((s, i) => s + i.weight, 0) * 0.4);
    return {
      instance: { capacity, items } satisfies Knapsack,
      statement: `Choose crates with total weight at most ${capacity} to maximise total value.`,
    };
  },
  evaluate(k: Knapsack, solution) {
    const optimal = knapsackOptimum(k);
    const p = z
      .object({ items: indices(k.items.length) })
      .strict()
      .safeParse(solution);
    if (!p.success)
      return bad(
        "Expected { items: [indices] } with valid crate numbers.",
        optimal,
      );
    if (new Set(p.data.items).size !== p.data.items.length)
      return bad("A crate was listed twice.", optimal);
    const weight = p.data.items.reduce((s, i) => s + k.items[i].weight, 0);
    if (weight > k.capacity)
      return bad(
        `Total weight ${weight} is over the capacity ${k.capacity}.`,
        optimal,
      );
    const value = p.data.items.reduce((s, i) => s + k.items[i].value, 0);
    return { valid: true, score: optimal === 0 ? 1 : value / optimal, optimal };
  },
};

// ---------------------------------------------------------------- shortest path (Network)
type Graph = {
  nodes: number;
  edges: [number, number, number][];
  from: number;
  to: number;
};

function shortest(g: Graph): number {
  const dist = new Array<number>(g.nodes).fill(Infinity);
  const done = new Array<boolean>(g.nodes).fill(false);
  dist[g.from] = 0;
  for (let k = 0; k < g.nodes; k++) {
    let u = -1;
    for (let i = 0; i < g.nodes; i++)
      if (!done[i] && (u === -1 || dist[i] < dist[u])) u = i;
    if (u === -1 || dist[u] === Infinity) break;
    done[u] = true;
    for (const [a, b, w] of g.edges) {
      if (a === u && dist[u] + w < dist[b]) dist[b] = dist[u] + w;
      if (b === u && dist[u] + w < dist[a]) dist[a] = dist[u] + w;
    }
  }
  return dist[g.to];
}

const route: Family = {
  slug: "relay-route",
  title: "Relay route",
  category: "Network",
  difficulty: "easy",
  summary:
    "Find the cheapest path between two relay stations over a given set of links. Links work both ways.",
  solutionFormat: '{ "path": [station numbers from start to end] }',
  generate(r) {
    const nodes = 12;
    const edges: [number, number, number][] = [];
    // A ring keeps the graph connected; chords make the shortest route non-obvious.
    for (let i = 0; i < nodes; i++)
      edges.push([i, (i + 1) % nodes, r.int(1, 20)]);
    for (let i = 0; i < 14; i++) {
      const a = r.int(0, nodes - 1);
      const b = r.int(0, nodes - 1);
      if (a !== b) edges.push([a, b, r.int(1, 20)]);
    }
    const g: Graph = { nodes, edges, from: 0, to: nodes - 1 - r.int(0, 3) };
    return {
      instance: g,
      statement: `Go from station ${g.from} to station ${g.to} at the lowest total cost.`,
    };
  },
  evaluate(g: Graph, solution) {
    const optimal = shortest(g);
    const p = z
      .object({
        path: z
          .array(
            z
              .number()
              .int()
              .min(0)
              .max(g.nodes - 1),
          )
          .min(1)
          .max(64),
      })
      .strict()
      .safeParse(solution);
    if (!p.success)
      return bad("Expected { path: [station numbers] }.", optimal);
    const path = p.data.path;
    if (path[0] !== g.from || path[path.length - 1] !== g.to)
      return bad(
        `The path must start at ${g.from} and end at ${g.to}.`,
        optimal,
      );
    let cost = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [a, b] = [path[i], path[i + 1]];
      const w = Math.min(
        ...g.edges
          .filter(([x, y]) => (x === a && y === b) || (x === b && y === a))
          .map((e) => e[2]),
      );
      if (!Number.isFinite(w))
        return bad(`There is no link between ${a} and ${b}.`, optimal);
      cost += w;
    }
    return { valid: true, score: optimal === 0 ? 1 : optimal / cost, optimal };
  },
};

// ---------------------------------------------------------------- interval scheduling (Scheduling)
type Jobs = { jobs: { start: number; end: number }[] };

function maxJobs(j: Jobs): number {
  let count = 0;
  let free = -Infinity;
  for (const job of [...j.jobs].sort(
    (a, b) => a.end - b.end || a.start - b.start,
  ))
    if (job.start >= free) {
      count++;
      free = job.end;
    }
  return count;
}

const schedule: Family = {
  slug: "bay-schedule",
  title: "Bay schedule",
  category: "Scheduling",
  difficulty: "easy",
  summary:
    "One loading bay, many requested time slots. Fit in as many jobs as you can without overlap.",
  solutionFormat: '{ "selected": [indices of the jobs to run] }',
  generate(r) {
    const jobs = Array.from({ length: 18 }, () => {
      const start = r.int(0, 90);
      return { start, end: start + r.int(3, 25) };
    });
    return {
      instance: { jobs } satisfies Jobs,
      statement:
        "Pick the largest set of jobs where none overlap. A job may start exactly when another ends.",
    };
  },
  evaluate(j: Jobs, solution) {
    const optimal = maxJobs(j);
    const p = z
      .object({ selected: indices(j.jobs.length) })
      .strict()
      .safeParse(solution);
    if (!p.success)
      return bad("Expected { selected: [job numbers] }.", optimal);
    if (new Set(p.data.selected).size !== p.data.selected.length)
      return bad("A job was listed twice.", optimal);
    const chosen = p.data.selected
      .map((i) => j.jobs[i])
      .sort((a, b) => a.start - b.start);
    for (let i = 0; i + 1 < chosen.length; i++)
      if (chosen[i].end > chosen[i + 1].start)
        return bad("Two selected jobs overlap.", optimal);
    return {
      valid: true,
      score: optimal === 0 ? 1 : chosen.length / optimal,
      optimal,
    };
  },
};

export const FAMILIES: readonly Family[] = [knapsack, route, schedule];
export const FAMILY_BY_SLUG = new Map(FAMILIES.map((f) => [f.slug, f]));
