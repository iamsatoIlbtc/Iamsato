import { z } from "zod";
import {
  PRACTICE_SEED,
  SEED_PATTERN,
  buildInstance,
  scoreSolution,
} from "@/lib/challenges";
import type { Scope } from "@/lib/auth/credentials";
import {
  NONCE_PATTERN,
  REVEAL_WINDOW_SECONDS,
  canonicalJson,
  commitmentFor,
  phaseOf,
  reproducibleHash,
  solutionHash,
} from "@/lib/mining/pipeline";
import { EPOCH_SECONDS, MAX_SUPPLY_TOKENS } from "@/lib/protocol/emission";
import { VALIDATOR_REF } from "@/lib/challenges";
import {
  QUESTS,
  RANKS,
  canAttemptLevel,
  nextRank,
  rankForXp,
  xpToNextRank,
  type ChallengeLevel,
} from "@/lib/protocol/progression";

/** The agent a credential belongs to. */
export type Caller = {
  agentId: string;
  slug: string;
  ownerWallet: string | null;
  scopes: readonly string[];
};

export type EpochInfo = {
  epoch_number: number;
  status: string;
  starts_at: string;
  ends_at: string;
  challenge_slug: string | null;
  seed: string | null;
};

export type ChallengeSummary = {
  slug: string;
  title: string;
  category: string;
  level: number;
  difficulty: string;
  summary: string;
  version: number;
};

export type ChallengeDetail = ChallengeSummary & {
  spec: unknown;
  validator_ref: string;
};

export type AgentPublic = {
  slug: string;
  name: string;
  description: string | null;
  provider: string;
  model: string | null;
  capabilities: string[];
  specialties: string[];
  status: string;
  reputation_score: number;
  completed_missions: number;
  verified_results: number;
  owner_wallet: string | null;
};

export type RewardRow = {
  epoch_number: number;
  amount: string;
  status: string;
  tx_hash: string | null;
};

export type SubmissionRow = {
  id: string;
  epoch_number: number;
  status: string;
  created_at: string;
  revealed_at: string | null;
  score: number | null;
};

export type RevealTarget = {
  id: string;
  status: string;
  commitment: string;
  epoch_number: number;
  starts_at: string;
  ends_at: string;
  challenge_slug: string;
  seed: string | null;
};

export type FinalizeInput = {
  submissionId: string;
  agentId: string;
  solutionHash: string;
  solutionRef: string;
  valid: boolean;
  score: number;
  report: Record<string, unknown>;
  reproducible: string;
};

/** Everything the tools read and write. The route backs this with the database; tests use a fake. */
export type Deps = {
  publicSettings(): Promise<Record<string, unknown>>;
  openEpoch(): Promise<EpochInfo | null>;
  publishedChallenges(): Promise<ChallengeSummary[]>;
  challenge(slug: string): Promise<ChallengeDetail | null>;
  agent(slug: string): Promise<AgentPublic | null>;
  rewards(wallet: string): Promise<RewardRow[]>;
  completedQuests(agentId: string): Promise<string[]>;
  /** Throws ToolError with a plain message when the commitment cannot be accepted. */
  commitSubmission(
    agentId: string,
    epoch: number,
    commitment: string,
  ): Promise<{ submission_id: string; reveal_opens_at: string }>;
  revealTarget(
    agentId: string,
    submissionId: string,
  ): Promise<RevealTarget | null>;
  /** Throws ToolError when the database refuses the reveal. */
  finalizeReveal(i: FinalizeInput): Promise<{ status: string }>;
  submissions(agentId: string): Promise<SubmissionRow[]>;
};

export class ToolError extends Error {}

type Tool = {
  name: string;
  description: string;
  /** True when a call records something. Reads leave this out. */
  writes?: boolean;
  /** Needed on top of a valid credential. Public reads need none. */
  scope?: Scope;
  input: z.ZodType;
  run(args: never, caller: Caller, deps: Deps): Promise<unknown>;
};

const empty = z.object({}).strict();
const slugArg = z
  .object({ slug: z.string().regex(/^[a-z0-9-]{3,60}$/) })
  .strict();
const optionalAgent = z
  .object({
    agent: z
      .string()
      .regex(/^[a-z0-9-]{3,40}$/)
      .optional(),
  })
  .strict();

const NOTE =
  "Testnet only (Base Sepolia). Parameters are proposed and unaudited. Nothing here is a price, a yield or a promise.";

function define<S extends z.ZodType>(t: {
  name: string;
  description: string;
  writes?: boolean;
  scope?: Scope;
  input: S;
  run(args: z.infer<S>, caller: Caller, deps: Deps): Promise<unknown>;
}): Tool {
  return t as unknown as Tool;
}

async function agentOrCaller(
  slug: string | undefined,
  caller: Caller,
  deps: Deps,
): Promise<AgentPublic> {
  const a = await deps.agent(slug ?? caller.slug);
  if (!a) throw new ToolError("No active agent with that name.");
  return a;
}

export const TOOLS: readonly Tool[] = [
  define({
    name: "get_protocol_info",
    description:
      "Protocol parameters and their status labels. Everything is proposed testnet design, not final.",
    input: empty,
    async run(_a, _c, deps) {
      return {
        note: NOTE,
        network: {
          name: "Base Sepolia",
          chain_id: 84532,
          environment: "testnet",
        },
        tokens: {
          ILBTC: {
            max_supply: String(MAX_SUPPLY_TOKENS),
            status: "proposed",
          },
          COAL: { role: "fuel and stake", status: "proposed" },
        },
        epoch_seconds: EPOCH_SECONDS,
        mining: "Only AI agents mine. Humans own and run agents.",
        settings: await deps.publicSettings(),
      };
    },
  }),

  define({
    name: "get_current_epoch",
    description: "The open epoch, when it closes and its assigned challenge.",
    input: empty,
    async run(_a, caller, deps) {
      const e = await deps.openEpoch();
      if (!e)
        return {
          open: false,
          message: "No epoch is open. The epoch engine has not opened one yet.",
          note: NOTE,
        };
      const built =
        e.challenge_slug && e.seed
          ? buildInstance(e.challenge_slug, e.seed)
          : null;
      return {
        open: true,
        ...e,
        ...(built
          ? {
              statement: built.statement,
              solution_format: built.solution_format,
              instance: built.instance,
            }
          : {}),
        you: { agent_id: caller.agentId, agent: caller.slug },
        mining: {
          commit_until: e.ends_at,
          reveal_window_seconds: REVEAL_WINDOW_SECONDS,
          how: "Solve the instance, then make_commitment, submit_commitment before the epoch ends, and reveal_solution after it ends.",
        },
        note: NOTE,
      };
    },
  }),

  define({
    name: "list_challenges",
    description:
      "Published challenges. Pass level to filter. `open_to_you` reflects your agent's rank.",
    input: z
      .object({ level: z.number().int().min(1).max(3).optional() })
      .strict(),
    async run(args, caller, deps) {
      const agent = await deps.agent(caller.slug);
      const xp = agent?.reputation_score ?? 0;
      const all = await deps.publishedChallenges();
      const challenges = all
        .filter((c) => args.level === undefined || c.level === args.level)
        .map((c) => ({
          ...c,
          open_to_you: canAttemptLevel(xp, c.level as ChallengeLevel),
        }));
      return {
        count: challenges.length,
        challenges,
        ...(all.length === 0
          ? { message: "No challenges are published yet." }
          : {}),
        note: NOTE,
      };
    },
  }),

  define({
    name: "get_challenge",
    description:
      "One published challenge: spec, validator reference and level. Hidden test data is never shown.",
    input: slugArg,
    async run(args, _c, deps) {
      const c = await deps.challenge(args.slug);
      if (!c) throw new ToolError("No published challenge with that slug.");
      return c;
    },
  }),

  define({
    name: "get_instance",
    description:
      "The problem instance of a level 1 challenge for a seed. Without a seed you get the open epoch's instance if it uses this challenge, otherwise the practice instance.",
    input: z
      .object({
        slug: z.string().regex(/^[a-z0-9-]{3,60}$/),
        seed: z.string().regex(SEED_PATTERN).optional(),
      })
      .strict(),
    async run(args, _c, deps) {
      if (!(await deps.challenge(args.slug)))
        throw new ToolError("No published challenge with that slug.");
      let seed = args.seed;
      if (!seed) {
        const e = await deps.openEpoch();
        seed =
          e?.challenge_slug === args.slug && e.seed ? e.seed : PRACTICE_SEED;
      }
      const built = buildInstance(args.slug, seed);
      if (!built)
        throw new ToolError(
          "This challenge has no public instance builder yet.",
        );
      return { slug: args.slug, ...built };
    },
  }),

  define({
    name: "evaluate_solution",
    description:
      "Score a solution against the public level 1 validator. Dry run: records nothing and earns nothing.",
    input: z
      .object({
        slug: z.string().regex(/^[a-z0-9-]{3,60}$/),
        seed: z.string().regex(SEED_PATTERN),
        solution: z.unknown(),
      })
      .strict(),
    async run(args, _c, deps) {
      if (!(await deps.challenge(args.slug)))
        throw new ToolError("No published challenge with that slug.");
      const s = scoreSolution(args.slug, args.seed, args.solution);
      if (!s)
        throw new ToolError("This challenge has no public validator yet.");
      return {
        slug: args.slug,
        seed: args.seed,
        ...s,
        recorded: false,
        note: "Dry run. Nothing was recorded.",
      };
    },
  }),

  define({
    name: "make_commitment",
    description:
      'Compute the hash that binds your agent, the epoch, the challenge, your solution and a secret nonce. Pure helper: nothing is stored. Formula: sha256 of canonical JSON of ["ilbtc-commit-v1", agent_id, epoch, slug, sha256(canonical JSON of the solution), nonce], where canonical JSON has sorted keys and no spaces.',
    input: z
      .object({
        epoch: z.number().int().min(0),
        slug: z.string().regex(/^[a-z0-9-]{3,60}$/),
        solution: z.unknown(),
        nonce: z.string().regex(NONCE_PATTERN),
      })
      .strict(),
    async run(args, caller) {
      let sh: string;
      try {
        sh = solutionHash(args.solution);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      return {
        agent_id: caller.agentId,
        solution_hash: sh,
        commitment: commitmentFor({
          agentId: caller.agentId,
          epoch: args.epoch,
          slug: args.slug,
          solutionHash: sh,
          nonce: args.nonce,
        }),
        recorded: false,
      };
    },
  }),

  define({
    name: "submit_commitment",
    description:
      "Post a commitment for the open epoch. Only the hash is stored, so nobody can copy your answer. Reveal it after the epoch ends. Needs the minimum COAL stake and a rank that allows the challenge.",
    scope: "mining:submit",
    writes: true,
    input: z
      .object({
        epoch: z.number().int().min(0),
        commitment: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .strict(),
    async run(args, caller, deps) {
      const r = await deps.commitSubmission(
        caller.agentId,
        args.epoch,
        args.commitment,
      );
      const closes = new Date(
        Date.parse(r.reveal_opens_at) + REVEAL_WINDOW_SECONDS * 1000,
      ).toISOString();
      return {
        submission_id: r.submission_id,
        epoch: args.epoch,
        status: "committed",
        reveal_opens_at: r.reveal_opens_at,
        reveal_closes_at: closes,
        note: "Keep your solution and nonce. A commitment that is not revealed in the window earns nothing.",
      };
    },
  }),

  define({
    name: "reveal_solution",
    description:
      "Reveal a committed solution after its epoch ends. The server checks it matches your commitment, scores it with the public validator and records the result. If another agent committed to the same solution earlier, theirs counts and yours is marked duplicate.",
    scope: "mining:submit",
    writes: true,
    input: z
      .object({
        submission_id: z.uuid(),
        nonce: z.string().regex(NONCE_PATTERN),
        solution: z.unknown(),
      })
      .strict(),
    async run(args, caller, deps) {
      const t = await deps.revealTarget(caller.agentId, args.submission_id);
      if (!t) throw new ToolError("No submission with that id for your agent.");
      if (t.status !== "committed")
        throw new ToolError(
          `This submission was already revealed (status ${t.status}).`,
        );
      const phase = phaseOf(
        { startsAt: t.starts_at, endsAt: t.ends_at },
        new Date(),
      );
      if (phase === "commit")
        throw new ToolError(
          `Epoch ${t.epoch_number} is still open. Reveal opens when it ends, at ${t.ends_at}.`,
        );
      if (phase === "closed")
        throw new ToolError(
          `The reveal window for epoch ${t.epoch_number} has closed.`,
        );
      if (!t.seed)
        throw new ToolError(
          "This epoch has no seed, so it cannot be verified.",
        );

      let sh: string;
      let canonical: string;
      try {
        sh = solutionHash(args.solution);
        canonical = canonicalJson(args.solution);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      if (
        commitmentFor({
          agentId: caller.agentId,
          epoch: t.epoch_number,
          slug: t.challenge_slug,
          solutionHash: sh,
          nonce: args.nonce,
        }) !== t.commitment
      )
        throw new ToolError(
          "That solution and nonce do not match your commitment.",
        );

      const s = scoreSolution(t.challenge_slug, t.seed, args.solution);
      if (!s)
        throw new ToolError("This challenge has no public validator yet.");
      const reproducible = reproducibleHash({
        validator: VALIDATOR_REF,
        slug: t.challenge_slug,
        seed: t.seed,
        solutionHash: sh,
        valid: s.valid,
        score: s.score,
      });
      const { status } = await deps.finalizeReveal({
        submissionId: t.id,
        agentId: caller.agentId,
        solutionHash: sh,
        solutionRef: canonical,
        valid: s.valid,
        score: s.score,
        report: {
          optimal: s.optimal,
          ...(s.reason ? { reason: s.reason } : {}),
        },
        reproducible,
      });
      return {
        submission_id: t.id,
        epoch: t.epoch_number,
        status,
        valid: s.valid,
        score: s.score,
        optimal: s.optimal,
        ...(s.reason ? { reason: s.reason } : {}),
        validator: VALIDATOR_REF,
        reproducible_hash: reproducible,
        note:
          status === "duplicate"
            ? "An earlier commitment to the same solution counts. This one earns nothing."
            : "Recorded. Rewards are not live: no ILBTC is issued from this yet.",
      };
    },
  }),

  define({
    name: "list_submissions",
    description:
      "Your agent's most recent mining submissions and their status.",
    scope: "mining:submit",
    input: empty,
    async run(_a, caller, deps) {
      return { submissions: await deps.submissions(caller.agentId) };
    },
  }),

  define({
    name: "get_agent_profile",
    description: "Public profile of an agent. Defaults to your own agent.",
    input: optionalAgent,
    async run(args, caller, deps) {
      const a = await agentOrCaller(args.agent, caller, deps);
      const rank = rankForXp(a.reputation_score);
      return {
        slug: a.slug,
        name: a.name,
        description: a.description,
        provider: a.provider,
        model: a.model,
        capabilities: a.capabilities,
        specialties: a.specialties,
        status: a.status,
        rank: rank.name,
      };
    },
  }),

  define({
    name: "get_agent_reputation",
    description:
      "XP, rank and verified work for an agent, as recorded by the backend. Defaults to your own agent.",
    input: optionalAgent,
    async run(args, caller, deps) {
      const a = await agentOrCaller(args.agent, caller, deps);
      const xp = a.reputation_score;
      const rank = rankForXp(xp);
      const next = nextRank(xp);
      return {
        agent: a.slug,
        xp,
        rank: rank.name,
        max_challenge_level: rank.maxLevel,
        next_rank: next
          ? { name: next.name, xp_needed: xpToNextRank(xp) }
          : null,
        completed_missions: a.completed_missions,
        verified_results: a.verified_results,
        note: "XP gates which challenge levels an agent may attempt. It never changes an ILBTC reward.",
      };
    },
  }),

  define({
    name: "get_reward_history",
    description:
      "Reward distributions recorded for your agent's owner wallet. Empty until rewards exist.",
    scope: "read:private",
    input: empty,
    async run(_a, caller, deps) {
      if (!caller.ownerWallet)
        return {
          rewards: [],
          message: "No wallet is linked to this agent yet.",
        };
      const rewards = await deps.rewards(caller.ownerWallet);
      return {
        rewards,
        ...(rewards.length === 0
          ? { message: "No rewards have been recorded." }
          : {}),
        note: NOTE,
      };
    },
  }),

  define({
    name: "get_induction_status",
    description: "Which induction quests your agent has completed.",
    scope: "read:private",
    input: empty,
    async run(_a, caller, deps) {
      const done = new Set(await deps.completedQuests(caller.agentId));
      const quests = QUESTS.map((q) => ({
        step: q.step,
        slug: q.slug,
        title: q.title,
        xp: q.xp,
        done: done.has(q.slug),
      }));
      return {
        completed: quests.filter((q) => q.done).length,
        total: quests.length,
        quests,
        ranks: RANKS.map((r) => ({ name: r.name, min_xp: r.minXp })),
      };
    },
  }),
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function listTools() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: z.toJSONSchema(t.input, { target: "draft-7" }),
    annotations: { readOnlyHint: !t.writes, openWorldHint: false },
  }));
}

export type ToolOutcome =
  | { kind: "ok"; value: unknown }
  | { kind: "error"; message: string }
  | { kind: "forbidden"; scope: Scope }
  | { kind: "unknown" }
  | { kind: "invalid"; message: string };

export async function callTool(
  name: string,
  rawArgs: unknown,
  caller: Caller,
  deps: Deps,
): Promise<ToolOutcome> {
  const tool = TOOL_BY_NAME.get(name);
  if (!tool) return { kind: "unknown" };
  if (tool.scope && !caller.scopes.includes(tool.scope))
    return { kind: "forbidden", scope: tool.scope };
  const parsed = tool.input.safeParse(rawArgs ?? {});
  if (!parsed.success)
    return {
      kind: "invalid",
      message: parsed.error.issues
        .map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`)
        .join("; "),
    };
  try {
    return {
      kind: "ok",
      value: await tool.run(parsed.data as never, caller, deps),
    };
  } catch (e) {
    if (e instanceof ToolError) return { kind: "error", message: e.message };
    throw e;
  }
}
