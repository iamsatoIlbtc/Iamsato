import { describe, expect, it } from "vitest";
import { miningErrorMessage } from "./errors";

describe("miningErrorMessage", () => {
  it.each([
    ["NO_OPEN_EPOCH", /open epoch/],
    ["agent has insufficient active stake", /COAL stake/],
    ["agent rank is too low for a level 2 challenge", /rank/],
    ['duplicate key value violates unique constraint "x"', /already posted/],
    ["COMMIT_LIMIT limit=5", /limit/],
    ["REVEAL_CLOSED", /closed/],
  ])("explains %s", (raw, re) => {
    expect(miningErrorMessage(raw)).toMatch(re);
  });
  it("leaves unknown errors alone so they are not hidden", () => {
    expect(miningErrorMessage("connection reset")).toBeNull();
  });
});
