import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type {
  AgentPublic,
  ChallengeDetail,
  ChallengeSummary,
  Deps,
  EpochInfo,
  RewardRow,
} from "./tools";

type Admin = NonNullable<ReturnType<typeof adminClient>>;

/** Public columns of a challenge version. Private test data is deliberately not in this list. */
const VERSION_COLS = "version, spec, validator_ref, published_at";

type ChallengeRow = {
  slug: string;
  title: string;
  category: string;
  level: number;
  difficulty: string;
  summary: string;
  challenge_versions: {
    version: number;
    spec: unknown;
    validator_ref: string;
    published_at: string | null;
  }[];
};

function latest(row: ChallengeRow) {
  return row.challenge_versions
    .filter((v) => v.published_at)
    .sort((a, b) => b.version - a.version)[0];
}

export function dbDeps(admin: Admin): Deps {
  const summary = (r: ChallengeRow): ChallengeSummary | null => {
    const v = latest(r);
    if (!v) return null;
    return {
      slug: r.slug,
      title: r.title,
      category: r.category,
      level: r.level,
      difficulty: r.difficulty,
      summary: r.summary,
      version: v.version,
    };
  };

  return {
    async publicSettings() {
      const { data, error } = await admin
        .from("protocol_settings")
        .select("key, value")
        .eq("is_public", true)
        .order("key");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
    },

    async openEpoch(): Promise<EpochInfo | null> {
      const { data, error } = await admin
        .from("mining_epochs")
        .select(
          "epoch_number, status, starts_at, ends_at, seed, challenges(slug)",
        )
        .eq("status", "open")
        .order("epoch_number", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const ch = data.challenges as
        { slug: string } | { slug: string }[] | null;
      return {
        epoch_number: Number(data.epoch_number),
        status: data.status,
        starts_at: data.starts_at,
        ends_at: data.ends_at,
        seed: data.seed ?? null,
        challenge_slug: Array.isArray(ch)
          ? (ch[0]?.slug ?? null)
          : (ch?.slug ?? null),
      };
    },

    async publishedChallenges() {
      const { data, error } = await admin
        .from("challenges")
        .select(
          `slug, title, category, level, difficulty, summary, challenge_versions(${VERSION_COLS})`,
        )
        .eq("status", "published")
        .order("level")
        .order("slug");
      if (error) throw error;
      return ((data ?? []) as unknown as ChallengeRow[])
        .map(summary)
        .filter((c): c is ChallengeSummary => c !== null);
    },

    async challenge(slug): Promise<ChallengeDetail | null> {
      const { data, error } = await admin
        .from("challenges")
        .select(
          `slug, title, category, level, difficulty, summary, challenge_versions(${VERSION_COLS})`,
        )
        .eq("status", "published")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const row = data as unknown as ChallengeRow;
      const s = summary(row);
      const v = latest(row);
      if (!s || !v) return null;
      return { ...s, spec: v.spec, validator_ref: v.validator_ref };
    },

    async agent(slug): Promise<AgentPublic | null> {
      const { data, error } = await admin
        .from("agents")
        .select(
          "slug, name, description, provider, model, capabilities, specialties, status, reputation_score, completed_missions, verified_results, owner_wallet",
        )
        .eq("slug", slug)
        .eq("status", "active")
        .maybeSingle();
      if (error) throw error;
      return (data as AgentPublic | null) ?? null;
    },

    async rewards(wallet): Promise<RewardRow[]> {
      const { data, error } = await admin
        .from("reward_distributions")
        .select("epoch_number, amount, status, tx_hash")
        .eq("recipient_wallet", wallet)
        .order("epoch_number", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []).map((r) => ({
        epoch_number: Number(r.epoch_number),
        amount: String(r.amount),
        status: r.status,
        tx_hash: r.tx_hash,
      }));
    },

    async completedQuests(agentId) {
      const { data, error } = await admin
        .from("agent_quest_progress")
        .select("quest_slug")
        .eq("agent_id", agentId);
      if (error) throw error;
      return (data ?? []).map((r) => r.quest_slug);
    },
  };
}
