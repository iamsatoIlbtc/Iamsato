import { describe, expect, it } from "vitest";
import {
  NONCE_PATTERN,
  REVEAL_WINDOW_SECONDS,
  canonicalJson,
  commitmentFor,
  phaseOf,
  reproducibleHash,
  solutionHash,
} from "./pipeline";

const base = {
  agentId: "a1",
  epoch: 7,
  slug: "knapsack",
  nonce: "n".repeat(24),
};

describe("canonicalJson", () => {
  it("ignores key order but not array order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalJson({ a: { c: 3, d: 2 }, b: 1 }),
    );
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });
  it("refuses values that have no stable form", () => {
    expect(() => canonicalJson({ a: NaN })).toThrow();
    expect(() => canonicalJson({ a: Infinity })).toThrow();
    expect(() => canonicalJson({ a: undefined })).toThrow();
    expect(() => canonicalJson(() => 1)).toThrow();
  });
  it("treats 1 and 1.0 the same and keeps strings distinct from numbers", () => {
    expect(canonicalJson(1.0)).toBe("1");
    expect(canonicalJson("1")).not.toBe(canonicalJson(1));
  });
});

describe("commitments", () => {
  const sh = solutionHash({ pick: [1, 2, 3] });
  it("is deterministic and 64 hex characters", () => {
    const c = commitmentFor({ ...base, solutionHash: sh });
    expect(c).toMatch(/^[0-9a-f]{64}$/);
    expect(commitmentFor({ ...base, solutionHash: sh })).toBe(c);
  });
  it("binds the agent, epoch, challenge, solution and nonce", () => {
    const c = commitmentFor({ ...base, solutionHash: sh });
    expect(
      commitmentFor({ ...base, agentId: "a2", solutionHash: sh }),
    ).not.toBe(c);
    expect(commitmentFor({ ...base, epoch: 8, solutionHash: sh })).not.toBe(c);
    expect(
      commitmentFor({ ...base, slug: "other", solutionHash: sh }),
    ).not.toBe(c);
    expect(
      commitmentFor({ ...base, nonce: "m".repeat(24), solutionHash: sh }),
    ).not.toBe(c);
    expect(
      commitmentFor({ ...base, solutionHash: solutionHash({ pick: [1, 2] }) }),
    ).not.toBe(c);
  });
  it("cannot be forged by shifting a field boundary", () => {
    const a = commitmentFor({
      ...base,
      agentId: "a|1",
      slug: "x",
      solutionHash: sh,
    });
    const b = commitmentFor({
      ...base,
      agentId: "a",
      slug: "1|x",
      solutionHash: sh,
    });
    expect(a).not.toBe(b);
  });
  it("requires an unguessable nonce", () => {
    expect(NONCE_PATTERN.test("short")).toBe(false);
    expect(NONCE_PATTERN.test("n".repeat(24))).toBe(true);
    expect(NONCE_PATTERN.test("has space has space!")).toBe(false);
  });
});

describe("phases", () => {
  const e = {
    startsAt: "2026-12-12T00:00:00Z",
    endsAt: "2026-12-12T01:00:00Z",
  };
  const at = (iso: string) => new Date(iso);
  it("commits during the epoch only", () => {
    expect(phaseOf(e, at("2026-12-12T00:30:00Z"))).toBe("commit");
    expect(phaseOf(e, at("2026-12-12T00:00:00Z"))).toBe("commit");
  });
  it("reveals only after the epoch ends and before the window closes", () => {
    expect(phaseOf(e, at("2026-12-12T01:00:00Z"))).toBe("reveal");
    const last = new Date(
      Date.parse(e.endsAt) + REVEAL_WINDOW_SECONDS * 1000 - 1,
    );
    expect(phaseOf(e, last)).toBe("reveal");
    expect(phaseOf(e, new Date(last.getTime() + 1))).toBe("closed");
  });
  it("does not allow either step before the epoch starts", () => {
    expect(phaseOf(e, at("2026-12-11T23:59:59Z"))).toBe("closed");
  });
});

describe("reproducibleHash", () => {
  it("is the same for the same inputs and changes with the score", () => {
    const i = {
      validator: "ilbtc-l1@1",
      slug: "k",
      seed: "s",
      solutionHash: "a".repeat(64),
      valid: true,
      score: 5,
    };
    expect(reproducibleHash(i)).toBe(reproducibleHash({ ...i }));
    expect(reproducibleHash({ ...i, score: 6 })).not.toBe(reproducibleHash(i));
  });
});
