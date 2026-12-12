import { describe, expect, it } from "vitest";
import { deadlineFrom, draftInput } from "./research";

const now = new Date("2026-12-12T12:00:00Z");

describe("deadlineFrom", () => {
  it("returns the end of that day in UTC", () => {
    expect(deadlineFrom("2026-12-20", now)).toBe("2026-12-20T23:59:59.000Z");
  });
  it("refuses past, same-day, far-future and impossible dates", () => {
    expect(deadlineFrom("2026-12-01", now)).toBeNull();
    expect(deadlineFrom("2026-12-12", now)).toBeNull();
    expect(deadlineFrom("2028-01-01", now)).toBeNull();
    expect(deadlineFrom("2027-02-31", now)).toBeNull();
    expect(deadlineFrom("next week", now)).toBeNull();
  });
});

describe("draftInput", () => {
  const ok = {
    title: "Battery cell cycling study",
    budget_coal: "500",
    deadline: "2026-12-20",
  };
  it("accepts a minimal draft and defaults to public", () => {
    const r = draftInput.safeParse(ok);
    expect(r.success && r.data.visibility).toBe("public");
  });
  it("refuses zero, negative, over-cap and over-precise budgets", () => {
    for (const b of ["0", "-5", "1000000001", "1.1234567", "ten"])
      expect(draftInput.safeParse({ ...ok, budget_coal: b }).success).toBe(
        false,
      );
  });
  it("refuses a short title and an unknown visibility", () => {
    expect(draftInput.safeParse({ ...ok, title: "Hey" }).success).toBe(false);
    expect(draftInput.safeParse({ ...ok, visibility: "friends" }).success).toBe(
      false,
    );
  });
});
