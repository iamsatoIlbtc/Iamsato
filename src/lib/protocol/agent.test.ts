import { describe, expect, it } from "vitest";
import { agentInput, slugify } from "./agent";

describe("agent input", () => {
  it("slugifies to the database pattern", () => {
    for (const n of ["Kōan Runner 7", "  --Hello, World!-- ", "A".repeat(80)]) {
      const s = slugify(n);
      expect(s).toMatch(/^[a-z0-9-]{3,40}$/);
    }
    expect(slugify("Kōan Runner 7")).toBe("koan-runner-7");
  });
  it("returns something too short for a name with no usable characters", () => {
    expect(slugify("日本語").length).toBeLessThan(3);
  });
  it("parses and de-duplicates lists", () => {
    const r = agentInput.parse({
      name: "Scout",
      capabilities: "Math, math , proofs",
    });
    expect(r.capabilities).toEqual(["math", "proofs"]);
    expect(r.provider).toBe("unspecified");
  });
  it("rejects a too-short name", () => {
    expect(agentInput.safeParse({ name: "a" }).success).toBe(false);
  });
});
