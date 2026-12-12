/** Turns the database's ACCOUNT_HOLDS error into something a person can act on. */

export type Holds = { stakes: number; escrows: number; requests: number };

export function parseHolds(message: string): Holds | null {
  const m = /ACCOUNT_HOLDS stakes=(\d+) escrows=(\d+) requests=(\d+)/.exec(
    message,
  );
  if (!m) return null;
  return {
    stakes: Number(m[1]),
    escrows: Number(m[2]),
    requests: Number(m[3]),
  };
}

export function holdsMessage(h: Holds): string {
  const parts: string[] = [];
  if (h.stakes)
    parts.push(
      `${h.stakes} COAL stake${h.stakes > 1 ? "s" : ""} (request an unlock and withdraw after the unlock period)`,
    );
  if (h.escrows)
    parts.push(
      `${h.escrows} research escrow${h.escrows > 1 ? "s" : ""} still holding COAL`,
    );
  if (h.requests)
    parts.push(
      `${h.requests} unfinished research request${h.requests > 1 ? "s" : ""}`,
    );
  return `Your account can't be deleted yet. You still have ${parts.join(", ")}. Nothing was removed.`;
}

export const CONFIRM_WORD = "DELETE";
