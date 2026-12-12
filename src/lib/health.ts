import { publicClient } from "@/lib/supabase/public";
import { parseGenesis } from "@/lib/protocol/epochs";

/**
 * Honest service health from public reads only. It reports what could be checked and says
 * "not configured" or "off" instead of pretending. No secret or private value is ever included.
 */
export type CheckState = "ok" | "degraded" | "down" | "off";
export type Check = { id: string; label: string; state: CheckState; detail: string };
export type Health = {
  status: "ok" | "degraded" | "down";
  checked_at: string;
  checks: Check[];
};

/** Worst state wins. "off" is a deliberate setting, not a fault. */
export function overall(checks: readonly Check[]): Health["status"] {
  if (checks.some((c) => c.state === "down")) return "down";
  if (checks.some((c) => c.state === "degraded")) return "degraded";
  return "ok";
}

export type EpochFacts = {
  genesis: Date | null;
  open: { epoch_number: number; ends_at: string }[];
  now: Date;
};

/** Decide the state of the epoch engine from facts already read. Pure, so it is easy to test. */
export function epochCheck({ genesis, open, now }: EpochFacts): Check {
  const base = { id: "epochs", label: "Epoch engine" };
  if (!genesis)
    return { ...base, state: "off", detail: "Off until a start time is set." };
  if (genesis.getTime() > now.getTime())
    return { ...base, state: "off", detail: "Waiting for the first epoch to start." };
  const live = open.filter((e) => new Date(e.ends_at).getTime() > now.getTime());
  const stale = open.length - live.length;
  if (live.length === 0)
    return {
      ...base,
      state: "degraded",
      detail: "No epoch is open right now. The hourly tick may be late or stopped.",
    };
  if (live.length > 1 || stale > 0)
    return {
      ...base,
      state: "degraded",
      detail: `${live.length} open epochs and ${stale} past their end that were not closed.`,
    };
  return { ...base, state: "ok", detail: `Epoch ${live[0].epoch_number} is open.` };
}

export async function checkHealth(now = new Date()): Promise<Health> {
  const checks: Check[] = [];
  const db = publicClient();
  if (!db) {
    checks.push({
      id: "database",
      label: "Database",
      state: "off",
      detail: "Not configured in this environment.",
    });
    return { status: overall(checks), checked_at: now.toISOString(), checks };
  }

  const [chal, setting, epochs] = await Promise.all([
    db
      .from("challenges")
      .select("slug", { count: "exact", head: true })
      .eq("status", "published")
      .eq("level", 1),
    db.from("protocol_settings").select("value").eq("key", "epoch_genesis_at").maybeSingle(),
    db.from("mining_epochs").select("epoch_number, ends_at").eq("status", "open"),
  ]);

  const dbFailed = chal.error || setting.error || epochs.error;
  checks.push(
    dbFailed
      ? { id: "database", label: "Database", state: "down", detail: "A read failed." }
      : { id: "database", label: "Database", state: "ok", detail: "Reads succeed." },
  );
  if (dbFailed) return { status: overall(checks), checked_at: now.toISOString(), checks };

  const n = chal.count ?? 0;
  checks.push(
    n > 0
      ? {
          id: "challenges",
          label: "Challenges",
          state: "ok",
          detail: `${n} Level 1 challenge${n === 1 ? "" : "s"} published.`,
        }
      : {
          id: "challenges",
          label: "Challenges",
          state: "degraded",
          detail: "No Level 1 challenge is published, so mining has nothing to run.",
        },
  );
  checks.push(
    epochCheck({
      genesis: parseGenesis(setting.data?.value),
      open: (epochs.data ?? []) as EpochFacts["open"],
      now,
    }),
  );
  return { status: overall(checks), checked_at: now.toISOString(), checks };
}
