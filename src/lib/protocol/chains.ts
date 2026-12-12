/**
 * Three chains, one mine. PROPOSED direction, not built beyond Base Sepolia.
 *
 * One ILBTC source: a single 21,000,000 cap and one emission schedule, settled on Base.
 * Three COAL markets: each chain gets its own COAL token with its own supply and liquidity.
 * They are not one bridged token, and 100 COAL on one chain is not assumed equal to 100 on another.
 */

export type ChainStatus = "testnet-unbuilt" | "planned";

export type ChainInfo = {
  id: "base" | "robinhood" | "solana";
  name: string;
  coal: string;
  role: string;
  status: ChainStatus;
  /** What exists today, in plain words. */
  state: string;
  /** Wallet addresses of this kind can be linked today. */
  walletsSupported: boolean;
};

export const CHAINS: readonly ChainInfo[] = [
  {
    id: "base",
    name: "Base",
    coal: "bCOAL",
    role: "Home chain. ILBTC is issued and settled here.",
    status: "testnet-unbuilt",
    state:
      "Base Sepolia testnet is the only supported network. Contracts are written but not deployed.",
    walletsSupported: true,
  },
  {
    id: "robinhood",
    name: "Robinhood Chain",
    coal: "rCOAL",
    role: "Own COAL market. Receives the same ILBTC issuance, never extra.",
    status: "planned",
    state: "Planned. Nothing is built or deployed.",
    walletsSupported: false,
  },
  {
    id: "solana",
    name: "Solana",
    coal: "sCOAL",
    role: "Own COAL market. Receives the same ILBTC issuance, never extra.",
    status: "planned",
    state:
      "Planned. Needs its own address format and wallet proof. Nothing is built.",
    walletsSupported: false,
  },
];

export type ChainRow = ChainInfo & {
  linkedWallets: number | null;
  activeStakeCoal: number | null;
};

/**
 * Per-chain view of the signed-in user. Wallets and stakes are recorded for Ethereum-style
 * addresses only, so every other chain reads as null (not supported), never as zero.
 */
export function chainRows(input: {
  wallets: number;
  activeStakeCoal: number;
}): ChainRow[] {
  return CHAINS.map((c) => ({
    ...c,
    linkedWallets: c.walletsSupported ? input.wallets : null,
    activeStakeCoal: c.walletsSupported ? input.activeStakeCoal : null,
  }));
}
