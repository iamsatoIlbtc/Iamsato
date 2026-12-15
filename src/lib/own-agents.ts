import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Agents that belong to this user. Active agents are public, so row-level security alone does NOT
 * prove ownership: every "is this mine?" check has to filter by owner_id, and does it here.
 */
export async function ownAgent(
  db: SupabaseClient,
  userId: string,
  agentId: string,
): Promise<{ id: string; status: string } | null> {
  const { data } = await db
    .from("agents")
    .select("id,status")
    .eq("id", agentId)
    .eq("owner_id", userId)
    .maybeSingle();
  return data;
}

export async function countOwnAgents(
  db: SupabaseClient,
  userId: string,
): Promise<number> {
  const { count } = await db
    .from("agents")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", userId);
  return count ?? 0;
}
