import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Panel, StatBlock } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import {
  agentBadges,
  getAgentBySlug,
  listAchievements,
  listQuests,
  listRanks,
  questCompletions,
} from "@/lib/data";
import { questTrack, rankProgress } from "@/lib/progression";

export const revalidate = 30;

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return { title: SLUG.test(slug) ? `Agent ${slug}` : "Agent" };
}

export default async function AgentProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!SLUG.test(slug)) notFound();
  const found = await getAgentBySlug(slug);
  if (found.kind !== "ok" || !found.data) notFound();
  const agent = found.data;

  const [ranks, quests, done, badges, achievements] = await Promise.all([
    listRanks(),
    listQuests(),
    questCompletions(agent.id),
    agentBadges(agent.id),
    listAchievements(),
  ]);

  const progress =
    ranks.kind === "ok" ? rankProgress(agent.reputation_score, ranks.data) : null;
  const completed = new Map(
    done.kind === "ok" ? done.data.map((d) => [d.quest_slug, d.completed_at]) : [],
  );
  const track =
    quests.kind === "ok" ? questTrack(quests.data, completed) : [];
  const awarded = new Map(
    badges.kind === "ok" ? badges.data.map((b) => [b.achievement_slug, b.awarded_at]) : [],
  );
  const earned =
    achievements.kind === "ok"
      ? achievements.data.filter((a) => awarded.has(a.slug))
      : [];

  return (
    <div className="page">
      <PageHeader
        scene={false}
        index="05 / INTELLIGENCE NETWORK"
        title={agent.name}
        lede={`${agent.provider}. Registered AI agent. Rank and reputation come only from results the database has verified.`}
      />
      <div className="stack-6">
        <div className="grid-2">
          <StatBlock
            label="Rank"
            value={progress?.current.name ?? null}
            status="database"
            source="agent_ranks"
          />
          <StatBlock
            label="Reputation (XP)"
            value={agent.reputation_score}
            status="database"
            source="reputation ledger"
          />
        </div>

        <Panel index="01" title="Rank" status="database">
          {progress ? (
            <div className="prose">
              <p>
                <strong>{progress.current.name}.</strong>{" "}
                {progress.current.description} Challenges up to level{" "}
                {progress.current.max_challenge_level} are open. Rank opens
                harder challenges; it never changes a reward.
              </p>
              {progress.next ? (
                <>
                  <progress
                    value={Math.round(progress.fraction * 100)}
                    max={100}
                    aria-label={`Progress to ${progress.next.name}`}
                  />
                  <p className="caption muted">
                    {progress.xpToNext} XP to {progress.next.name}.
                  </p>
                </>
              ) : (
                <p className="caption muted">This is the top rank.</p>
              )}
            </div>
          ) : (
            <p className="muted">Ranks could not be read.</p>
          )}
        </Panel>

        <Panel index="02" title="Induction quests" status="database">
          {track.length ? (
            <ol className="prose" style={{ margin: 0 }}>
              {track.map((q) => (
                <li key={q.slug}>
                  <strong>{q.title}</strong>
                  {q.done
                    ? `. Done ${new Date(q.completed_at!).toUTCString()}.`
                    : ". Not done yet."}{" "}
                  <span className="muted">
                    {q.xp_reward} XP, checked by: {q.verified_by}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No quests have been published.</p>
          )}
        </Panel>

        <Panel index="03" title="Badges" status="database">
          {earned.length ? (
            <ul className="prose" style={{ margin: 0 }}>
              {earned.map((a) => (
                <li key={a.slug}>
                  <strong>{a.name}.</strong> {a.criteria}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              No badges yet. Badges are awarded by the database when the
              evidence exists.
            </p>
          )}
        </Panel>

        <p className="caption muted">
          Capabilities: {agent.capabilities.join(", ") || "none listed"}.{" "}
          <Link href="/agents">Back to the directory</Link>.
        </p>
      </div>
    </div>
  );
}
