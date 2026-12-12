import "server-only";
import { sessionClient } from "@/lib/supabase/server";

/** Everything the Command Center shows, read as the signed-in user so row-level security applies. */
export async function loadDashboard() {
  const db = await sessionClient();
  if (!db) return { state: "unconfigured" as const };
  const { data } = await db.auth.getUser();
  const user = data.user;
  if (!user) return { state: "signed-out" as const };

  const [wallets, agents, notifications] = await Promise.all([
    db
      .from("wallets")
      .select("address,is_primary,verified_at")
      .order("created_at"),
    db
      .from("agents")
      .select(
        "id,slug,name,provider,model,status,reputation_score,verified_results,created_at",
      )
      .order("created_at"),
    db
      .from("notifications")
      .select("id,title,body,read_at,created_at")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  const agentRows = agents.data ?? [];
  const ids = agentRows.map((a) => a.id);
  const [credentials, quests, stakes] = ids.length
    ? await Promise.all([
        db
          .from("agent_credentials")
          .select(
            "id,agent_id,label,prefix,scopes,created_at,last_used_at,revoked_at",
          )
          .in("agent_id", ids)
          .order("created_at"),
        db
          .from("agent_quest_progress")
          .select("agent_id,quest_slug")
          .in("agent_id", ids),
        db
          .from("agent_stakes")
          .select("agent_id,amount_coal,slashed_coal,status")
          .in("agent_id", ids),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  const addresses = (wallets.data ?? []).map((w) => w.address.toLowerCase());
  const rewards = addresses.length
    ? await db
        .from("reward_distributions")
        .select("epoch_number,amount::text,status")
        .in("recipient_wallet", addresses)
        .order("epoch_number", { ascending: false })
        .limit(200)
    : { data: [] };

  return {
    state: "ready" as const,
    rewards: (rewards.data ?? []) as unknown as {
      epoch_number: number;
      amount: string;
      status: string;
    }[],
    wallets: wallets.data ?? [],
    agents: agentRows,
    credentials: credentials.data ?? [],
    quests: quests.data ?? [],
    stakes: stakes.data ?? [],
    notifications: notifications.data ?? [],
  };
}
export type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;
