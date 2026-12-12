import { describe, expect, it } from "vitest";
import { showIlbtc, summariseRewards } from "./rewards";

const E18 = 10n ** 18n;
describe("summariseRewards", () => {
  it("adds exactly, by status, beyond 2^53", () => {
    const s = summariseRewards([
      { epoch_number: 1, amount: (284n * E18 + 674657534246575342n).toString(), status: "recorded" },
      { epoch_number: 2, amount: (1n * E18).toString(), status: "claimable" },
      { epoch_number: 3, amount: (2n * E18).toString(), status: "claimed" },
      { epoch_number: 4, amount: "1", status: "recorded" },
    ]);
    expect(s.recorded).toBe(284n * E18 + 674657534246575343n);
    expect(s.claimable).toBe(E18);
    expect(s.claimed).toBe(2n * E18);
    expect(s.total).toBe(s.recorded + s.claimable + s.claimed);
    expect(s.count).toBe(4);
  });
  it("counts unreadable rows instead of guessing", () => {
    const s = summariseRewards([
      { epoch_number: 1, amount: "2.84e+20", status: "recorded" },
      { epoch_number: 2, amount: "5", status: "mystery" },
      { epoch_number: 3, amount: "-5", status: "recorded" },
    ]);
    expect(s).toMatchObject({ unreadable: 3, count: 0, total: 0n });
  });
  it("is empty for no rows", () => {
    expect(summariseRewards([]).total).toBe(0n);
  });
});

describe("showIlbtc", () => {
  it("formats base units", () => {
    expect(showIlbtc(3n * E18 + E18 / 2n)).toBe("3.5000 ILBTC");
  });
});
