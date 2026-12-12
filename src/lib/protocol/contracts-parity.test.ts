import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EPOCHS_PER_ERA,
  EPOCH_SECONDS,
  FIRST_ERA_TOKENS,
  FOUNDER_ALLOCATION_TOKENS,
  MINING_ALLOCATION_TOKENS,
  PROTOCOL_LIQUIDITY_TOKENS,
  epochMaxReward,
} from "./emission";

const sol = (f: string) =>
  readFileSync(new URL(`../../../contracts/src/${f}`, import.meta.url), "utf8");
const num = (s: string) => s.replace(/(?<=\d)_(?=\d)/g, "");

describe("Solidity constants match the TypeScript schedule", () => {
  it("token buckets", () => {
    const t = sol("ILBTC.sol");
    expect(t).toContain(
      `PUBLIC_CAP = ${MINING_ALLOCATION_TOKENS.toLocaleString("en-US").replace(/,/g, "_")}e18`,
    );
    expect(t).toContain(
      `LIQUIDITY_CAP = ${PROTOCOL_LIQUIDITY_TOKENS.toLocaleString("en-US").replace(/,/g, "_")}e18`,
    );
    expect(t).toContain(
      `FOUNDER_CAP = ${FOUNDER_ALLOCATION_TOKENS.toLocaleString("en-US").replace(/,/g, "_")}e18`,
    );
  });
  it("epoch and era constants", () => {
    const e = num(sol("EmissionSettlement.sol"));
    expect(e).toContain(`EPOCH_SECONDS=${EPOCH_SECONDS}`.replace("=", " = "));
    expect(e).toContain(`EPOCHS_PER_ERA = ${EPOCHS_PER_ERA}`);
    expect(e).toContain(`FIRST_ERA_ALLOCATION = ${FIRST_ERA_TOKENS}e18`);
  });
  it("the first epoch maximum quoted in the Solidity tests", () => {
    const t = num(
      readFileSync(
        new URL(
          "../../../contracts/test/EmissionSettlement.t.sol",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(t).toContain(`epochMaxReward(0), ${epochMaxReward(0n)}`);
  });
  it("founder vesting total", () => {
    expect(num(sol("FounderVesting.sol"))).toContain(
      `TOTAL = ${FOUNDER_ALLOCATION_TOKENS}e18`,
    );
  });
});
