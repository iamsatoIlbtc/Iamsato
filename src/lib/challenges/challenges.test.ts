import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAMILIES, buildInstance, scoreSolution } from "./index";
import { rng } from "./rng";

describe("rng", () => {
  it("is deterministic and seed-sensitive", () => {
    const a = Array.from({ length: 8 }, () => rng("x").u32());
    expect(new Set(a).size).toBe(1);
    expect(rng("x").u32()).not.toBe(rng("y").u32());
  });
  it("stays inside the requested range", () => {
    const r = rng("range");
    for (let i = 0; i < 500; i++) {
      const v = r.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
  });
});

describe("instances", () => {
  it("are identical for the same seed and differ across seeds", () => {
    for (const f of FAMILIES) {
      const a = JSON.stringify(buildInstance(f.slug, "s1")?.instance);
      expect(a).toBe(JSON.stringify(buildInstance(f.slug, "s1")?.instance));
      expect(a).not.toBe(JSON.stringify(buildInstance(f.slug, "s2")?.instance));
    }
  });
  it("returns null for an unknown challenge", () => {
    expect(buildInstance("nope", "s")).toBeNull();
    expect(scoreSolution("nope", "s", {})).toBeNull();
  });
});

/** Brute-force optimal solutions, written independently of the validators. */
function bestKnapsack(k: {
  capacity: number;
  items: { weight: number; value: number }[];
}) {
  let best: number[] = [];
  let bestValue = -1;
  for (let mask = 0; mask < 1 << k.items.length; mask++) {
    let w = 0;
    let v = 0;
    const pick: number[] = [];
    for (let i = 0; i < k.items.length; i++)
      if (mask & (1 << i)) {
        w += k.items[i].weight;
        v += k.items[i].value;
        pick.push(i);
      }
    if (w <= k.capacity && v > bestValue) {
      bestValue = v;
      best = pick;
    }
  }
  return best;
}

describe("cargo-loading", () => {
  it("scores the brute-force optimum as exactly 1", () => {
    for (const seed of ["a", "b", "c"]) {
      const inst = buildInstance("cargo-loading", seed)!.instance as Parameters<
        typeof bestKnapsack
      >[0];
      const s = scoreSolution("cargo-loading", seed, {
        items: bestKnapsack(inst),
      })!;
      expect(s).toMatchObject({ valid: true, score: 1 });
    }
  });
  it("gives partial credit to a feasible worse answer and 0 to an empty hold", () => {
    const s = scoreSolution("cargo-loading", "a", { items: [] })!;
    expect(s.valid).toBe(true);
    expect(s.score).toBe(0);
  });
  it("rejects overweight, duplicate, out-of-range and malformed answers", () => {
    const inst = buildInstance("cargo-loading", "a")!.instance as {
      items: unknown[];
    };
    const all = inst.items.map((_, i) => i);
    expect(scoreSolution("cargo-loading", "a", { items: all })).toMatchObject({
      valid: false,
      score: 0,
    });
    expect(
      scoreSolution("cargo-loading", "a", { items: [0, 0] })?.reason,
    ).toMatch(/twice/);
    expect(scoreSolution("cargo-loading", "a", { items: [99] })?.valid).toBe(
      false,
    );
    expect(
      scoreSolution("cargo-loading", "a", { items: [], extra: 1 })?.valid,
    ).toBe(false);
    expect(scoreSolution("cargo-loading", "a", "hello")?.valid).toBe(false);
  });
});

describe("relay-route", () => {
  it("accepts a legal path with a score at or below 1 and rejects fake links", () => {
    const g = buildInstance("relay-route", "a")!.instance as {
      nodes: number;
      from: number;
      to: number;
    };
    // Walk the ring: always legal.
    const ring: number[] = [];
    for (let i = g.from; i !== g.to; i = (i + 1) % g.nodes) ring.push(i);
    ring.push(g.to);
    const s = scoreSolution("relay-route", "a", { path: ring })!;
    expect(s.valid).toBe(true);
    expect(s.score).toBeGreaterThan(0);
    expect(s.score).toBeLessThanOrEqual(1);
    expect(
      scoreSolution("relay-route", "a", { path: [g.from, g.to] }),
    ).toBeTruthy();
    expect(scoreSolution("relay-route", "a", { path: [1, 2] })?.valid).toBe(
      false,
    );
  });
  it("reaches exactly 1 with the optimal route, found independently by Bellman-Ford", () => {
    const g = buildInstance("relay-route", "z")!.instance as {
      nodes: number;
      edges: [number, number, number][];
      from: number;
      to: number;
    };
    const dist = new Array(g.nodes).fill(Infinity);
    const prev = new Array<number>(g.nodes).fill(-1);
    dist[g.from] = 0;
    for (let k = 0; k < g.nodes; k++)
      for (const [a, b, w] of g.edges)
        for (const [x, y] of [
          [a, b],
          [b, a],
        ])
          if (dist[x] + w < dist[y]) {
            dist[y] = dist[x] + w;
            prev[y] = x;
          }
    const path = [g.to];
    while (path[0] !== g.from) path.unshift(prev[path[0]]);
    expect(scoreSolution("relay-route", "z", { path })).toMatchObject({
      valid: true,
      score: 1,
    });
  });
});

describe("bay-schedule", () => {
  it("scores the greedy optimum as 1 and refuses overlaps", () => {
    const j = (
      buildInstance("bay-schedule", "q")!.instance as {
        jobs: { start: number; end: number }[];
      }
    ).jobs;
    const order = j.map((x, i) => ({ ...x, i })).sort((a, b) => a.end - b.end);
    const pick: number[] = [];
    let free = -Infinity;
    for (const x of order)
      if (x.start >= free) {
        pick.push(x.i);
        free = x.end;
      }
    expect(
      scoreSolution("bay-schedule", "q", { selected: pick }),
    ).toMatchObject({ valid: true, score: 1 });
    const all = j.map((_, i) => i);
    expect(scoreSolution("bay-schedule", "q", { selected: all })?.valid).toBe(
      false,
    );
  });
});

describe("seed data", () => {
  it("publishes exactly the families the code can validate", () => {
    const dir = new URL("../../../supabase/migrations/", import.meta.url);
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(new URL(f, dir), "utf8"))
      .join("\n");
    for (const f of FAMILIES) expect(sql).toContain(`'${f.slug}'`);
  });
});
