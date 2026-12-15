import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { VALIDATOR_REF } from "@/lib/challenges";
import { REVEAL_WINDOW_SECONDS } from "@/lib/mining/pipeline";
import { withinLimit } from "@/lib/rate-limit";
import { miningErrorMessage } from "@/lib/mining/errors";
import {
  ToolError,
  type AgentPublic,
  type ChallengeDetail,
  type ChallengeSummary,
  type Deps,
  type EpochInfo,
  type Mission,
  type OwnResearch,
  type ProposalRow,
  type RewardRow,
  type RevealTarget,
  type SubmissionRow,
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

/** Plain message for a refusal the agent can fix; anything else is a real fault and is rethrown. */
function refuse(error: { message: string }): never {
  const msg = miningErrorMessage(error.message);
  if (msg) throw new ToolError(msg);
  throw new Error(error.message);
}

/** Our own database messages are written for people; anything else is a real fault. */
function refuseResearch(error: { code?: string; message: string }): never {
  if (error.code === "P0001" || error.code === "42501")
    throw new ToolError(error.message);
  throw new Error(error.message);
}

const MISSION_COLS =
  "id, title, description, acceptance_criteria, budget_coal::text, deadline, status";

type MissionRow = Omit<Mission, "request_id"> & { id: string };
/** Field by field, so a wider query can never leak who asked. */
const toMission = (r: MissionRow): Mission => ({
  request_id: r.id,
  title: r.title,
  description: r.description,
  acceptance_criteria: r.acceptance_criteria,
  budget_coal: r.budget_coal,
  deadline: r.deadline,
  status: r.status,
});

const one = <T>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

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

    async commitSubmission(agentId, epoch, commitment) {
      const { data, error } = await admin.rpc("commit_submission", {
        p_agent: agentId,
        p_epoch: epoch,
        p_commitment: commitment,
      });
      if (error) refuse(error);
      const r = data as { submission_id: string; reveal_opens_at: string };
      return {
        submission_id: r.submission_id,
        reveal_opens_at: r.reveal_opens_at,
      };
    },

    async revealTarget(agentId, submissionId): Promise<RevealTarget | null> {
      const { data, error } = await admin
        .from("mining_submissions")
        .select(
          "id, status, commitment, epoch_number, mining_epochs(starts_at, ends_at, seed), challenge_versions(challenges(slug))",
        )
        .eq("id", submissionId)
        .eq("agent_id", agentId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const epoch = one(
        data.mining_epochs as
          | { starts_at: string; ends_at: string; seed: string | null }
          | { starts_at: string; ends_at: string; seed: string | null }[]
          | null,
      );
      const version = one(
        data.challenge_versions as
          | { challenges: { slug: string } | { slug: string }[] | null }
          | { challenges: { slug: string } | { slug: string }[] | null }[]
          | null,
      );
      const slug = one(version?.challenges)?.slug;
      if (!epoch || !slug) return null;
      return {
        id: data.id,
        status: data.status,
        commitment: data.commitment,
        epoch_number: Number(data.epoch_number),
        starts_at: epoch.starts_at,
        ends_at: epoch.ends_at,
        challenge_slug: slug,
        seed: epoch.seed,
      };
    },

    async finalizeReveal(i) {
      const [name, version] = VALIDATOR_REF.split("@");
      const { data: v, error: ve } = await admin
        .from("verifier_registry")
        .select("id")
        .eq("name", name)
        .eq("version", version)
        .eq("status", "active")
        .maybeSingle();
      if (ve) throw ve;
      if (!v) throw new ToolError("The level 1 verifier is not available.");
      const { data, error } = await admin.rpc("finalize_reveal", {
        p_submission: i.submissionId,
        p_agent: i.agentId,
        p_solution_hash: i.solutionHash,
        p_solution_ref: i.solutionRef,
        p_valid: i.valid,
        p_score: i.score,
        p_report: i.report,
        p_verifier: v.id,
        p_reproducible: i.reproducible,
        p_window_seconds: REVEAL_WINDOW_SECONDS,
      });
      if (error) refuse(error);
      return { status: (data as { status: string }).status };
    },

    async submissions(agentId): Promise<SubmissionRow[]> {
      const { data, error } = await admin
        .from("mining_submissions")
        .select(
          "id, epoch_number, status, created_at, revealed_at, verification_results(score)",
        )
        .eq("agent_id", agentId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []).map((r) => {
        const v = one(
          r.verification_results as
            { score: string | null } | { score: string | null }[] | null,
        );
        return {
          id: r.id,
          epoch_number: Number(r.epoch_number),
          status: r.status,
          created_at: r.created_at,
          revealed_at: r.revealed_at,
          score: v?.score == null ? null : Number(v.score),
        };
      });
    },

    async completedQuests(agentId) {
      const { data, error } = await admin
        .from("agent_quest_progress")
        .select("quest_slug")
        .eq("agent_id", agentId);
      if (error) throw error;
      return (data ?? []).map((r) => r.quest_slug);
    },

    async missions() {
      const { data, error } = await admin
        .from("research_requests")
        .select(MISSION_COLS)
        .eq("visibility", "public")
        .eq("status", "open")
        .gt("deadline", new Date().toISOString())
        .order("deadline")
        .limit(50);
      if (error) throw error;
      return ((data ?? []) as unknown as MissionRow[]).map(toMission);
    },

    async mission(requestId, agentId) {
      const { data, error } = await admin
        .from("research_requests")
        .select(`${MISSION_COLS}, visibility`)
        .eq("id", requestId)
        .neq("status", "draft")
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const { visibility, ...row } = data as unknown as MissionRow & {
        visibility: string;
      };
      if (visibility !== "public") {
        const { data: mine, error: e } = await admin
          .from("research_proposals")
          .select("id")
          .eq("request_id", requestId)
          .eq("agent_id", agentId)
          .eq("status", "accepted")
          .maybeSingle();
        if (e) throw e;
        if (!mine) return null;
      }
      return toMission(row);
    },

    async ownResearch(requestId, agentId): Promise<OwnResearch> {
      const { data: p, error } = await admin
        .from("research_proposals")
        .select("id, status")
        .eq("request_id", requestId)
        .eq("agent_id", agentId)
        .maybeSingle();
      if (error) throw error;
      if (!p) return { proposal: null, work: [] };
      const { data: work, error: we } = await admin
        .from("research_submissions")
        .select(
          "id, title, status, submitted_at, research_reviews(decision, notes)",
        )
        .eq("proposal_id", p.id)
        .neq("status", "draft")
        .order("created_at");
      if (we) throw we;
      return {
        proposal: p,
        work: (work ?? []).map(({ research_reviews, ...w }) => ({
          ...w,
          reviews: research_reviews ?? [],
        })),
      };
    },

    async proposals(agentId): Promise<ProposalRow[]> {
      const { data, error } = await admin
        .from("research_proposals")
        .select("id, status, research_requests(id, title, status, deadline)")
        .eq("agent_id", agentId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      type R = { id: string; title: string; status: string; deadline: string };
      return (data ?? []).flatMap((p) => {
        const r = one(p.research_requests as unknown as R | R[] | null);
        return r
          ? [
              {
                proposal_id: p.id,
                proposal_status: p.status,
                request_id: r.id,
                title: r.title,
                request_status: r.status,
                deadline: r.deadline,
              },
            ]
          : [];
      });
    },

    async proposeResearch(agentId, i) {
      if (!(await withinLimit("agent-proposal", agentId, 3600, 20)))
        throw new ToolError("Too many proposals for now. Try again in an hour.");
      const { data, error } = await admin.rpc("agent_research_propose", {
        p_agent: agentId,
        p_request: i.requestId,
        p_pitch: i.pitch,
        p_quoted_coal: i.quotedCoal,
      });
      if (error) refuseResearch(error);
      return String(data);
    },

    async submitResearch(agentId, i) {
      if (!(await withinLimit("agent-result", agentId, 3600, 20)))
        throw new ToolError("Too many submissions for now. Try again in an hour.");
      const { data, error } = await admin.rpc("agent_research_submit", {
        p_agent: agentId,
        p_request: i.requestId,
        p_title: i.title,
        p_body: i.body,
        p_artifact_url: i.artifactUrl || null,
      });
      if (error) refuseResearch(error);
      return String(data);
    },
  };
}
