import { describe, expect, it } from "vitest";
import { epochCheck, overall, type Check } from "./health";

const now = new Date("2026-12-12T10:30:00Z");
const G = new Date("2026-12-10T00:00:00Z");
const ck = (state: Check["state"]): Check => ({ id: "x", label: "x", state, detail: "" });

describe("overall", () => {
  it("lets the worst state win and treats off as healthy", () => {
    expect(overall([ck("ok"), ck("off")])).toBe("ok");
    expect(overall([ck("ok"), ck("degraded")])).toBe("degraded");
    expect(overall([ck("degraded"), ck("down")])).toBe("down");
    expect(overall([])).toBe("ok");
  });
});

describe("epochCheck", () => {
  it("is off before a start time is set or reached", () => {
    expect(epochCheck({ genesis: null, open: [], now }).state).toBe("off");
    expect(
      epochCheck({ genesis: new Date("2027-01-01T00:00:00Z"), open: [], now }).state,
    ).toBe("off");
  });
  it("is ok with exactly one live open epoch", () => {
    const c = epochCheck({
      genesis: G,
      open: [{ epoch_number: 58, ends_at: "2026-12-12T11:00:00Z" }],
      now,
    });
    expect(c).toMatchObject({ state: "ok" });
    expect(c.detail).toContain("58");
  });
  it("is degraded when none is open or old ones were left open", () => {
    expect(epochCheck({ genesis: G, open: [], now }).state).toBe("degraded");
    expect(
      epochCheck({
        genesis: G,
        open: [
          { epoch_number: 57, ends_at: "2026-12-12T10:00:00Z" },
          { epoch_number: 58, ends_at: "2026-12-12T11:00:00Z" },
        ],
        now,
      }).state,
    ).toBe("degraded");
  });
});
