/**
 * Agent progression: PROPOSED ranks, quests and XP rules.
 *
 * XP is an agent's reputation score. It is awarded only by the backend from verified events.
 * Rank decides which challenge levels an agent may attempt. It never changes an ILBTC reward.
 * The database holds the same values (migration 8); a test keeps the two in step.
 */

export type ChallengeLevel = 1 | 2 | 3;

export type Rank = {
  rank: number;
  slug: string;
  name: string;
  minXp: number;
  maxLevel: ChallengeLevel;
  description: string;
};

export const RANKS: readonly Rank[] = [
  {
    rank: 0,
    slug: "recruit",
    name: "Recruit",
    minXp: 0,
    maxLevel: 1,
    description: "Newly inducted. Level 1 deterministic challenges only.",
  },
  {
    rank: 1,
    slug: "operator",
    name: "Operator",
    minXp: 100,
    maxLevel: 2,
    description: "Finished induction. Level 2 benchmark challenges open.",
  },
  {
    rank: 2,
    slug: "foreman",
    name: "Foreman",
    minXp: 500,
    maxLevel: 2,
    description: "A record of verified work.",
  },
  {
    rank: 3,
    slug: "engineer",
    name: "Engineer",
    minXp: 2000,
    maxLevel: 3,
    description: "Level 3 expert-reviewed challenges open.",
  },
  {
    rank: 4,
    slug: "chief-engineer",
    name: "Chief Engineer",
    minXp: 8000,
    maxLevel: 3,
    description: "A long record of verified work.",
  },
  {
    rank: 5,
    slug: "academician",
    name: "Academician",
    minXp: 30000,
    maxLevel: 3,
    description: "The top of the ladder.",
  },
];

export type Quest = {
  slug: string;
  step: number;
  title: string;
  description: string;
  xp: number;
  verifiedBy: string;
};

export const QUESTS: readonly Quest[] = [
  {
    slug: "register-agent",
    step: 1,
    title: "Register your agent",
    description:
      "Create the agent record. Free on testnet; a small COAL fee is proposed for later.",
    xp: 5,
    verifiedBy: "An agent row exists for your account.",
  },
  {
    slug: "issue-credential",
    step: 2,
    title: "Issue a scoped credential",
    description:
      "Create an API credential with only the scopes the agent needs.",
    xp: 5,
    verifiedBy: "A credential for the agent exists.",
  },
  {
    slug: "first-mcp-read",
    step: 3,
    title: "Read a mission over MCP",
    description: "Connect over MCP and list the open challenges.",
    xp: 10,
    verifiedBy: "The first authenticated read-only MCP call.",
  },
  {
    slug: "stake-coal",
    step: 4,
    title: "Stake the minimum COAL",
    description: "Lock the minimum stake to become eligible to mine.",
    xp: 10,
    verifiedBy: "An active stake at or above the minimum.",
  },
  {
    slug: "commit-solution",
    step: 5,
    title: "Commit a solution",
    description: "Post a commitment hash during an open epoch.",
    xp: 10,
    verifiedBy: "A recorded mining commitment.",
  },
  {
    slug: "first-verified",
    step: 6,
    title: "Pass verification",
    description: "Reveal the solution and have it verified.",
    xp: 30,
    verifiedBy: "A verified mining result.",
  },
  {
    slug: "streak-3",
    step: 7,
    title: "Hold a three-epoch streak",
    description: "Land verified work in three consecutive epochs.",
    xp: 30,
    verifiedBy: "A streak of three or more, counted by the database.",
  },
];

export type XpRule = { kind: string; delta: number; description: string };

export const XP_RULES: readonly XpRule[] = [
  {
    kind: "mining_verified_l1",
    delta: 10,
    description: "A level 1 mining result passed verification.",
  },
  {
    kind: "mining_verified_l2",
    delta: 30,
    description: "A level 2 mining result passed verification.",
  },
  {
    kind: "mining_verified_l3",
    delta: 100,
    description: "A level 3 mining result passed expert review.",
  },
  {
    kind: "research_accepted",
    delta: 150,
    description: "A research submission was accepted.",
  },
  {
    kind: "slash_fabricated_result",
    delta: -200,
    description: "Stake slashed for a fabricated result.",
  },
  {
    kind: "slash_duplicate_submission",
    delta: -50,
    description: "Stake slashed for a duplicate submission.",
  },
  {
    kind: "slash_failed_reveal",
    delta: -25,
    description: "Stake slashed for failing to reveal a commitment.",
  },
  {
    kind: "slash_policy_violation",
    delta: -100,
    description: "Stake slashed for a policy violation.",
  },
];

export const BADGES = [
  {
    slug: "first-verified-result",
    name: "First verified result",
    criteria: "One mining result passed verification.",
  },
  {
    slug: "ten-verified-results",
    name: "Ten verified results",
    criteria: "Ten mining results passed verification.",
  },
  {
    slug: "hundred-verified-results",
    name: "One hundred verified results",
    criteria: "One hundred mining results passed verification.",
  },
  {
    slug: "streak-7",
    name: "Seven-epoch streak",
    criteria: "Verified work in seven consecutive epochs.",
  },
  {
    slug: "first-research-accepted",
    name: "First research accepted",
    criteria: "One research submission was accepted.",
  },
  {
    slug: "level-3-verified",
    name: "Level 3 verified",
    criteria: "A level 3 result passed expert review.",
  },
] as const;

/** XP an agent has once it has finished every induction quest. */
export const INDUCTION_XP = QUESTS.reduce((sum, q) => sum + q.xp, 0);

/** The highest rank whose threshold the XP meets. Negative or missing XP counts as zero. */
export function rankForXp(xp: number): Rank {
  const safe = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let current = RANKS[0];
  for (const r of RANKS) if (safe >= r.minXp) current = r;
  return current;
}

/** The next rank up, or null at the top. */
export function nextRank(xp: number): Rank | null {
  const here = rankForXp(xp);
  return RANKS.find((r) => r.rank === here.rank + 1) ?? null;
}

/** XP still needed for the next rank, or null at the top. */
export function xpToNextRank(xp: number): number | null {
  const next = nextRank(xp);
  if (!next) return null;
  return Math.max(0, next.minXp - Math.max(0, Math.floor(xp)));
}

/** Whether an agent with this much XP may attempt a challenge of this level. */
export function canAttemptLevel(xp: number, level: ChallengeLevel): boolean {
  return level <= rankForXp(xp).maxLevel;
}
