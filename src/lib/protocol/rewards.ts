import { formatUnits } from "./emission";

export type RewardRow = {
  epoch_number: number | string;
  amount: string;
  status: string;
};

export type RewardSummary = {
  recorded: bigint;
  claimable: bigint;
  claimed: bigint;
  total: bigint;
  count: number;
  /** Rows whose amount could not be read as a whole number; never guessed. */
  unreadable: number;
};

/** Sum base-unit amounts by status. Amounts must arrive as text so nothing loses precision. */
export function summariseRewards(rows: readonly RewardRow[]): RewardSummary {
  const s: RewardSummary = {
    recorded: 0n,
    claimable: 0n,
    claimed: 0n,
    total: 0n,
    count: 0,
    unreadable: 0,
  };
  for (const r of rows) {
    if (typeof r.amount !== "string" || !/^\d+$/.test(r.amount)) {
      s.unreadable++;
      continue;
    }
    if (r.status !== "recorded" && r.status !== "claimable" && r.status !== "claimed") {
      s.unreadable++;
      continue;
    }
    const v = BigInt(r.amount);
    s[r.status] += v;
    s.total += v;
    s.count++;
  }
  return s;
}

export const showIlbtc = (v: bigint) => `${formatUnits(v, 4)} ILBTC`;
