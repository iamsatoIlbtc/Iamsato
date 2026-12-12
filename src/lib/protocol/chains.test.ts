import { describe, expect, it } from "vitest";
import { CHAINS, chainRows } from "./chains";

describe("chains", () => {
  it("lists Base, Robinhood Chain and Solana with their own COAL", () => {
    expect(CHAINS.map((c) => c.coal)).toEqual(["bCOAL", "rCOAL", "sCOAL"]);
  });
  it("marks nothing live: Base is testnet and unbuilt, the rest planned", () => {
    expect(CHAINS.find((c) => c.id === "base")?.status).toBe("testnet-unbuilt");
    expect(CHAINS.filter((c) => c.status === "planned")).toHaveLength(2);
  });
  it("shows unsupported chains as not supported, never as zero", () => {
    const rows = chainRows({ wallets: 2, activeStakeCoal: 150 });
    expect(rows[0]).toMatchObject({ linkedWallets: 2, activeStakeCoal: 150 });
    for (const r of rows.slice(1)) {
      expect(r.linkedWallets).toBeNull();
      expect(r.activeStakeCoal).toBeNull();
    }
  });
});
