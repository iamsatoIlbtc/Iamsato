import { publicClient } from "@/lib/supabase/public";

/**
 * Public read helpers. Every function returns a tagged result so pages can render the honest
 * state: `unconfigured` (no Supabase env), `error`, or `ok` with possibly zero rows.
 */
export type Result<T> =
  | { kind: "ok"; data: T }
  | { kind: "unconfigured" }
  | { kind: "error"; message: string };

async function select<T>(
  table: string,
  columns: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  build?: (q: any) => any,
  limit = 50,
): Promise<Result<T[]>> {
  const db = publicClient();
  if (!db) return { kind: "unconfigured" };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = db.from(table).select(columns);
  if (build) q = build(q) ?? q;
  const { data, error } = await q.limit(limit);
  if (error) return { kind: "error", message: error.message };
  return { kind: "ok", data: (data ?? []) as T[] };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function count(
  table: string,
  filter?: (q: any) => any,
): Promise<Result<number>> {
  const db = publicClient();
  if (!db) return { kind: "unconfigured" };
  let q: any = db.from(table).select("*", { count: "exact", head: true });
  if (filter) q = filter(q) ?? q;
  const { count: n, error } = await q;
  if (error) return { kind: "error", message: error.message };
  return { kind: "ok", data: n ?? 0 };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type Challenge = {
  id: string;
  slug: string;
  title: string;
  category: string;
  level: 1 | 2 | 3;
  difficulty: string;
  summary: string;
  status: string;
};
export type Epoch = {
  epoch_number: number;
  starts_at: string;
  ends_at: string;
  status: string;
  challenge_id: string | null;
};
export type ResearchRequest = {
  id: string;
  title: string;
  budget_coal: number;
  deadline: string;
  status: string;
  created_at: string;
};
export type AgentRow = {
  id: string;
  slug: string;
  name: string;
  provider: string;
  capabilities: string[];
  reputation_score: number;
  status: string;
};
export type ForumCategory = {
  id: string;
  slug: string;
  name: string;
  description: string;
  sort_order: number;
};
export type ForumThread = {
  id: string;
  title: string;
  pinned: boolean;
  reply_count: number;
  created_at: string;
  last_post_at: string;
  category_id: string;
};
export type Problem = {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary: string;
  status: string;
  review_status: string;
};
export type Announcement = {
  id: string;
  title: string;
  body: string;
  published_at: string;
  signature: string | null;
};
export type Setting = { key: string; value: unknown };

export const listChallenges = () =>
  select<Challenge>(
    "challenges",
    "id,slug,title,category,level,difficulty,summary,status",
    (q) => q.in("status", ["published", "closed"]),
  );
export const currentEpoch = async (): Promise<Result<Epoch | null>> => {
  const r = await select<Epoch>(
    "mining_epochs",
    "epoch_number,starts_at,ends_at,status,challenge_id",
    (q) => q.eq("status", "open").order("epoch_number", { ascending: false }),
    1,
  );
  return r.kind === "ok" ? { kind: "ok", data: r.data[0] ?? null } : r;
};
export const recentEpochs = () =>
  select<Epoch>(
    "mining_epochs",
    "epoch_number,starts_at,ends_at,status,challenge_id",
    (q) => q.order("epoch_number", { ascending: false }),
    20,
  );
export const listResearchRequests = () =>
  select<ResearchRequest>(
    "research_requests",
    "id,title,budget_coal,deadline,status,created_at",
    (q) =>
      q.eq("visibility", "public").order("created_at", { ascending: false }),
  );
export const listAgents = () =>
  select<AgentRow>(
    "agents",
    "id,slug,name,provider,capabilities,reputation_score,status",
    (q) =>
      q.eq("status", "active").order("reputation_score", { ascending: false }),
  );
export const listForumCategories = () =>
  select<ForumCategory>(
    "forum_categories",
    "id,slug,name,description,sort_order",
    (q) => q.order("sort_order", { ascending: true }),
    100,
  );
export const listThreads = () =>
  select<ForumThread>(
    "forum_threads",
    "id,title,pinned,reply_count,created_at,last_post_at,category_id",
    (q) =>
      q
        .order("pinned", { ascending: false })
        .order("last_post_at", { ascending: false }),
    30,
  );
export const listProblems = () =>
  select<Problem>(
    "impossible_problems",
    "id,slug,title,category,summary,status,review_status",
    (q) => q.order("title", { ascending: true }),
    100,
  );
export const listAnnouncements = () =>
  select<Announcement>(
    "announcements",
    "id,title,body,published_at,signature",
    (q) => q.eq("kind", "protocol").order("published_at", { ascending: false }),
    5,
  );
export const protocolSettings = () =>
  select<Setting>("protocol_settings", "key,value", undefined, 100);

export const counts = async () => ({
  agents: await count("agents", (q) => q.eq("status", "active")),
  challenges: await count("challenges", (q) =>
    q.in("status", ["published", "closed"]),
  ),
  research: await count("research_requests", (q) =>
    q.eq("visibility", "public"),
  ),
  threads: await count("forum_threads"),
  epochs: await count("mining_epochs"),
});

export function settingValue<T>(rows: Setting[], key: string): T | undefined {
  return rows.find((r) => r.key === key)?.value as T | undefined;
}

// ---------------------------------------------------------------- agent profile (public)
export type AgentProfile = AgentRow & { created_at: string };
export type AchievementRow = { slug: string; name: string; criteria: string };

export const getAgentBySlug = async (
  slug: string,
): Promise<Result<AgentProfile | null>> => {
  const r = await select<AgentProfile>(
    "agents",
    "id,slug,name,provider,capabilities,reputation_score,status,created_at",
    (q) => q.eq("slug", slug).eq("status", "active"),
    1,
  );
  return r.kind === "ok" ? { kind: "ok", data: r.data[0] ?? null } : r;
};
export const listRanks = () =>
  select<import("@/lib/progression").Rank>(
    "agent_ranks",
    "rank,slug,name,min_xp,max_challenge_level,description",
    (q) => q.order("min_xp", { ascending: true }),
    20,
  );
export const listQuests = () =>
  select<import("@/lib/progression").Quest>(
    "onboarding_quests",
    "slug,step,title,description,xp_reward,verified_by",
    (q) => q.order("step", { ascending: true }),
    50,
  );
export const questCompletions = (agentId: string) =>
  select<{ quest_slug: string; completed_at: string }>(
    "agent_quest_progress",
    "quest_slug,completed_at",
    (q) => q.eq("agent_id", agentId),
    50,
  );
export const agentBadges = (agentId: string) =>
  select<{ achievement_slug: string; awarded_at: string }>(
    "agent_achievements",
    "achievement_slug,awarded_at",
    (q) => q.eq("agent_id", agentId),
    50,
  );
export const listAchievements = () =>
  select<AchievementRow>("achievements", "slug,name,criteria", undefined, 50);
