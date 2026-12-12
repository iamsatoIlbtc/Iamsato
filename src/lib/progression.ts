/**
 * Pure helpers for the progression game. XP is the agent's reputation score, written only by the
 * database from verified events; these functions only read it. Rank gates challenge level and
 * never changes a reward.
 */
export type Rank = {
  rank: number;
  slug: string;
  name: string;
  min_xp: number;
  max_challenge_level: number;
  description: string;
};
export type Quest = {
  slug: string;
  step: number;
  title: string;
  description: string;
  xp_reward: number;
  verified_by: string;
};

/** The highest rank whose threshold the XP reaches. Null only when no ranks are loaded. */
export function rankFor(xp: number, ranks: readonly Rank[]): Rank | null {
  const sorted = [...ranks].sort((a, b) => a.min_xp - b.min_xp);
  let best: Rank | null = null;
  for (const r of sorted) if (xp >= r.min_xp) best = r;
  return best;
}

export type RankProgress = {
  current: Rank;
  next: Rank | null;
  /** XP still needed for the next rank; 0 at the top. */
  xpToNext: number;
  /** 0 to 1 within the current band; 1 at the top. */
  fraction: number;
};

export function rankProgress(
  xp: number,
  ranks: readonly Rank[],
): RankProgress | null {
  const current = rankFor(xp, ranks);
  if (!current) return null;
  const next =
    [...ranks]
      .sort((a, b) => a.min_xp - b.min_xp)
      .find((r) => r.min_xp > current.min_xp) ?? null;
  if (!next) return { current, next: null, xpToNext: 0, fraction: 1 };
  const span = next.min_xp - current.min_xp;
  return {
    current,
    next,
    xpToNext: Math.max(0, next.min_xp - xp),
    fraction: Math.min(1, Math.max(0, (xp - current.min_xp) / span)),
  };
}

export type QuestState = Quest & { done: boolean; completed_at: string | null };

/** The quest track in order, each marked done from the backend's completion records. */
export function questTrack(
  quests: readonly Quest[],
  completed: ReadonlyMap<string, string>,
): QuestState[] {
  return [...quests]
    .sort((a, b) => a.step - b.step)
    .map((q) => ({
      ...q,
      done: completed.has(q.slug),
      completed_at: completed.get(q.slug) ?? null,
    }));
}
