import "server-only";
import { researchInbox, type InboxRequest } from "@/lib/next-action";
import { sessionClient } from "@/lib/supabase/server";

/** Everything the Command Center shows, read as the signed-in user so row-level security applies. */
export async function loadDashboard() {
  const db = await sessionClient();
  if (!db) return { state: "unconfigured" as const };
  const { data } = await db.auth.getUser();
  const user = data.user;
  if (!user) return { state: "signed-out" as const };

  const [wallets, agents, notifications, requests] = await Promise.all([
    db
      .from("wallets")
      .select("address,is_primary,verified_at")
      .order("created_at"),
    db
      .from("agents")
      .select(
        "id,slug,name,provider,model,status,reputation_score,verified_results,created_at",
      )
      // Active agents are public, so ownership has to be asked for.
      .eq("owner_id", user.id)
      .order("created_at"),
    db
      .from("notifications")
      .select("id,title,body,read_at,created_at")
      .order("created_at", { ascending: false })
      .limit(5),
    db
      .from("research_requests")
      .select(
        "id,title,status,deadline,requester_id,assigned_researcher_id,research_proposals(status)",
      )
      .or(`requester_id.eq.${user.id},assigned_researcher_id.eq.${user.id}`)
      .in("status", ["open", "in_progress", "submitted", "disputed"])
      .order("deadline")
      .limit(50),
  ]);
  type Row = Omit<InboxRequest, "pendingProposals"> & {
    research_proposals: { status: string }[] | null;
  };
  const inbox = researchInbox(
    ((requests.data ?? []) as unknown as Row[]).map((r) => ({
      ...r,
      pendingProposals: (r.research_proposals ?? []).filter(
        (p) => p.status === "pending",
      ).length,
    })),
    user.id,
    new Date(),
  );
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
    inbox,
    /** Parts that could not be read. Shown, so an outage never looks like an empty account. */
    failed: [
      wallets.error ? "wallets" : null,
      agents.error ? "agents" : null,
      requests.error ? "research" : null,
      notifications.error ? "notifications" : null,
    ].filter((x): x is string => x !== null),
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
