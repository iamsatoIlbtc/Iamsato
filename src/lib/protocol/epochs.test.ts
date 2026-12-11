import { describe, expect, it } from "vitest";
import { epochMaxReward } from "./emission";
import {
  challengeFor,
  epochAt,
  epochBounds,
  parseGenesis,
  planTick,
} from "./epochs";

const G = new Date("2026-12-10T00:00:00Z");
const at = (h: number, m = 0) => new Date(G.getTime() + (h * 60 + m) * 60_000);
const POOL = ["relay-route", "bay-schedule", "cargo-loading"];

describe("epoch clock", () => {
  it("counts hours from genesis and nothing before it", () => {
    expect(epochAt(G, at(0))).toBe(0);
    expect(epochAt(G, at(0, 59))).toBe(0);
    expect(epochAt(G, at(1))).toBe(1);
    expect(epochAt(G, at(-1))).toBeNull();
  });
  it("gives back-to-back hour windows", () => {
    expect(epochBounds(G, 2)).toEqual({
      starts_at: "2026-12-10T02:00:00.000Z",
      ends_at: "2026-12-10T03:00:00.000Z",
    });
  });
  it("parses only real timestamps", () => {
    expect(parseGenesis(null)).toBeNull();
    expect(parseGenesis("soon")).toBeNull();
    expect(parseGenesis("2026-12-10T00:00:00Z")?.getTime()).toBe(G.getTime());
  });
});

describe("challenge rotation", () => {
  it("rotates in slug order and is independent of input order", () => {
    expect([0, 1, 2, 3].map((n) => challengeFor(n, POOL))).toEqual([
      "bay-schedule",
      "cargo-loading",
      "relay-route",
      "bay-schedule",
    ]);
    expect(challengeFor(5, [...POOL].reverse())).toBe(challengeFor(5, POOL));
    expect(challengeFor(0, [])).toBeNull();
  });
});

describe("planTick", () => {
  it("opens the current epoch with its challenge and reward cap", () => {
    const p = planTick({
      now: at(3, 10),
      genesis: G,
      open: [],
      currentExists: () => false,
      pool: POOL,
    });
    expect(p.close).toEqual([]);
    expect(p.open).toMatchObject({
      epoch_number: 3,
      status: "open",
      challenge_slug: "bay-schedule",
      reward_cap: epochMaxReward(3n).toString(),
      starts_at: "2026-12-10T03:00:00.000Z",
    });
  });
  it("closes overdue epochs and never backfills missed ones", () => {
    const p = planTick({
      now: at(5, 1),
      genesis: G,
      open: [{ epoch_number: 1, ends_at: epochBounds(G, 1).ends_at }],
      currentExists: () => false,
      pool: POOL,
    });
    expect(p.close).toEqual([1]);
    expect(p.open?.epoch_number).toBe(5);
  });
  it("keeps an epoch open until its end", () => {
    const p = planTick({
      now: at(1, 59),
      genesis: G,
      open: [{ epoch_number: 1, ends_at: epochBounds(G, 1).ends_at }],
      currentExists: (n) => n === 1,
      pool: POOL,
    });
    expect(p).toEqual({ close: [], open: null });
  });
  it("is idempotent once the current epoch exists", () => {
    const p = planTick({
      now: at(2),
      genesis: G,
      open: [],
      currentExists: () => true,
      pool: POOL,
    });
    expect(p.open).toBeNull();
  });
  it("records an empty epoch with no reward when nothing is published", () => {
    const p = planTick({
      now: at(0),
      genesis: G,
      open: [],
      currentExists: () => false,
      pool: [],
    });
    expect(p.open).toMatchObject({
      status: "empty",
      challenge_slug: null,
      reward_cap: "0",
    });
  });
  it("does nothing before genesis", () => {
    const p = planTick({
      now: at(-2),
      genesis: G,
      open: [],
      currentExists: () => false,
      pool: POOL,
    });
    expect(p.open).toBeNull();
  });
});
