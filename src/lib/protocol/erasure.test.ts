import { describe, expect, it } from "vitest";
import { holdsMessage, parseHolds } from "./erasure";

describe("erasure messages", () => {
  it("reads the database error", () => {
    expect(parseHolds("ACCOUNT_HOLDS stakes=2 escrows=0 requests=1")).toEqual({
      stakes: 2,
      escrows: 0,
      requests: 1,
    });
    expect(parseHolds("something else")).toBeNull();
  });
  it("lists only what is actually held and says nothing was removed", () => {
    const m = holdsMessage({ stakes: 1, escrows: 0, requests: 2 });
    expect(m).toMatch(/1 COAL stake /);
    expect(m).toMatch(/2 unfinished research requests/);
    expect(m).not.toMatch(/escrow/);
    expect(m).toMatch(/Nothing was removed/);
  });
});
