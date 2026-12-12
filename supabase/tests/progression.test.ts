import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  BADGES,
  QUESTS,
  RANKS,
  XP_RULES,
} from "../../src/lib/protocol/progression";
import { U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;
const DENIED = /permission denied|row-level security|append-only|immutable/i;
const WALLET = `0x${"a".repeat(40)}`;

const q = (sql: string, params?: unknown[]) => db.query(sql, params);
const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
const num = (r: { rows: unknown[] }, key: string) =>
  Number((r.rows[0] as Record<string, string>)[key]);

async function newAgent(slug: string, owner = U1): Promise<string> {
  const r = await svc(() =>
    q(
      "insert into public.agents (owner_id, slug, name) values ($1, $2, $3) returning id",
      [owner, slug, slug],
    ),
  );
  const id = (r.rows[0] as { id: string }).id;
  await svc(() =>
    q(
      "insert into public.agent_stakes (agent_id, owner_wallet, amount_coal, status, staked_at) values ($1, $2, 10000, 'active', now())",
      [id, WALLET],
    ),
  );
  return id;
}

let versionL1 = "";
let versionL2 = "";
let n = 0;

async function commit(
  agent: string,
  version: string,
  epoch: number,
): Promise<string> {
  n += 1;
  const r = await svc(() =>
    q(
      `insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
       values ($1, $2, $3, $4, $5) returning id`,
      [epoch, version, U1, agent, n.toString(16).padStart(64, "0")],
    ),
  );
  return (r.rows[0] as { id: string }).id;
}

beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, U2);
  await svc(async () => {
    for (const [slug, level] of [
      ["prog-l1", 1],
      ["prog-l2", 2],
    ] as const) {
      await q(
        "insert into public.challenges (slug, title, category, level, status) values ($1, $1, 'Logistics', $2, 'published')",
        [slug, level],
      );
      await q(
        "insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) select id, 1, 'v1', now() from public.challenges where slug = $1",
        [slug],
      );
    }
    for (let e = 10; e <= 16; e++) {
      await q(
        "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status) values ($1, now(), now() + interval '1 hour', 'open')",
        [e],
      );
    }
  });
  await svc(() =>
    q(
      `insert into public.research_requests (requester_id, title, budget_coal, deadline, status)
       values ($1, 'Agent only request', 10, now() + interval '7 days', 'open')`,
      [U2],
    ),
  );
  const v = await q(
    "select v.id, c.level from public.challenge_versions v join public.challenges c on c.id = v.challenge_id where c.slug in ('prog-l1', 'prog-l2') order by c.level",
  );
  versionL1 = (v.rows[0] as { id: string }).id;
  versionL2 = (v.rows[1] as { id: string }).id;
});
afterAll(async () => {
  await db.close();
});

describe("database seed matches the TypeScript module", () => {
  it("ranks", async () => {
    const r = await q(
      "select rank, slug, name, min_xp, max_challenge_level, description from public.agent_ranks order by rank",
    );
    expect(
      r.rows.map((x) => {
        const row = x as Record<string, unknown>;
        return {
          rank: row.rank,
          slug: row.slug,
          name: row.name,
          minXp: row.min_xp,
          maxLevel: row.max_challenge_level,
          description: row.description,
        };
      }),
    ).toEqual(RANKS.map((x) => ({ ...x })));
  });

  it("quests", async () => {
    const r = await q(
      "select slug, step, title, description, xp_reward, verified_by from public.onboarding_quests order by step",
    );
    expect(
      r.rows.map((x) => {
        const row = x as Record<string, unknown>;
        return {
          slug: row.slug,
          step: row.step,
          title: row.title,
          description: row.description,
          xp: row.xp_reward,
          verifiedBy: row.verified_by,
        };
      }),
    ).toEqual(QUESTS.map((x) => ({ ...x })));
  });

  it("xp rules and badges", async () => {
    const x = await q(
      "select kind, delta, description from public.xp_rules order by delta desc, kind",
    );
    const dbRules = x.rows.map(
      (r) => r as { kind: string; delta: number; description: string },
    );
    const tsRules = [...XP_RULES].sort(
      (a, b) => b.delta - a.delta || a.kind.localeCompare(b.kind),
    );
    expect(dbRules.map((r) => ({ ...r }))).toEqual(
      tsRules.map((r) => ({ ...r })),
    );

    const b = await q(
      "select slug, name, criteria from public.achievements order by slug",
    );
    const tsBadges = [...BADGES].sort((p, c) => p.slug.localeCompare(c.slug));
    expect(b.rows.map((r) => ({ ...(r as object) }))).toEqual(
      tsBadges.map((r) => ({ ...r })),
    );
  });
});

describe("agent-only", () => {
  it("rejects mining work and research proposals that name no agent", async () => {
    await expect(
      svc(() =>
        q(
          `insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, commitment)
           values (10, $1, $2, $3)`,
          [versionL1, U1, "f".repeat(64)],
        ),
      ),
    ).rejects.toThrow(/requires an agent|null value|not-null/i);
    await expect(
      svc(() =>
        q(
          `insert into public.research_proposals (request_id, researcher_id, pitch, quoted_coal)
           select id, $1, 'A proposal long enough to pass the check', 5 from public.research_requests where title = 'Agent only request'`,
          [U1],
        ),
      ),
    ).rejects.toThrow(/null value|not-null/i);
  });

  it("stops a user from proposing with someone else's agent, or with a suspended one", async () => {
    const theirs = await newAgent("someone-elses", U2);
    const mine = await newAgent("my-pending-agent", U1); // status defaults to 'pending'
    for (const agentId of [theirs, mine]) {
      await expect(
        as(db, { role: "authenticated", uid: U1 }, () =>
          q(
            `insert into public.research_proposals (request_id, researcher_id, agent_id, pitch, quoted_coal)
             select id, $1, $2, 'A proposal long enough to pass the check', 5 from public.research_requests where title = 'Agent only request'`,
            [U1, agentId],
          ),
        ),
      ).rejects.toThrow(DENIED);
    }
    await svc(() =>
      q("update public.agents set status = 'active' where id = $1", [mine]),
    );
    const ok = await as(db, { role: "authenticated", uid: U1 }, () =>
      q(
        `insert into public.research_proposals (request_id, researcher_id, agent_id, pitch, quoted_coal)
         select id, $1, $2, 'A proposal long enough to pass the check', 5 from public.research_requests where title = 'Agent only request'`,
        [U1, mine],
      ),
    );
    expect(ok.affectedRows).toBe(1);
  });
});

describe("rank gating and the XP ledger", () => {
  it("keeps a Recruit off level 2 until the XP arrives, then lets it in", async () => {
    const agent = await newAgent("gated");
    await expect(commit(agent, versionL2, 10)).rejects.toThrow(
      /rank is too low/i,
    );
    await commit(agent, versionL1, 10);

    await svc(() =>
      q(
        "insert into public.reputation_events (agent_id, kind, delta, ref_table, ref_id) values ($1, 'mining_verified_l1', 100, 'mining_submissions', 'seed-xp')",
        [agent],
      ),
    );
    const rank = await q("select public.agent_rank_of($1) as r", [agent]);
    expect(num(rank, "r")).toBe(1);
    await commit(agent, versionL2, 10);
  });

  it("awards XP once per source record and never lets the score go negative", async () => {
    const agent = await newAgent("ledger");
    const award = () =>
      svc(() =>
        q(
          "insert into public.reputation_events (agent_id, kind, delta, ref_table, ref_id) values ($1, 'mining_verified_l1', 10, 'mining_submissions', 'sub-1')",
          [agent],
        ),
      );
    await award();
    await expect(award()).rejects.toThrow(/duplicate key/i);
    const score = await q(
      "select reputation_score as s from public.agents where id = $1",
      [agent],
    );
    expect(num(score, "s")).toBe(10);

    await svc(() =>
      q(
        "insert into public.reputation_events (agent_id, kind, delta, ref_table, ref_id) values ($1, 'slash_fabricated_result', -200, 'stake_slashes', 'sl-1')",
        [agent],
      ),
    );
    const after = await q(
      "select reputation_score as s from public.agents where id = $1",
      [agent],
    );
    expect(num(after, "s")).toBe(0);
  });

  it("makes the ledger append-only and closed to clients", async () => {
    await expect(
      svc(() => q("update public.reputation_events set delta = 999")),
    ).rejects.toThrow(DENIED);
    await expect(
      svc(() => q("delete from public.reputation_events")),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "insert into public.reputation_events (agent_id, kind, delta) select id, 'cheat', 9999 from public.agents limit 1",
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q("update public.agents set reputation_score = 99999"),
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe("induction quests", () => {
  it("must be completed in order, award XP once, and be backend-written", async () => {
    const agent = await newAgent("inductee");
    const done = (slug: string) =>
      svc(() =>
        q(
          "insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values ($1, $2, 'evidence-1')",
          [agent, slug],
        ),
      );

    await expect(done("issue-credential")).rejects.toThrow(/previous step/i);
    await done("register-agent");
    await expect(done("register-agent")).rejects.toThrow(/duplicate key/i);
    const xp = await q(
      "select reputation_score as s from public.agents where id = $1",
      [agent],
    );
    expect(num(xp, "s")).toBe(5);

    await done("issue-credential");
    await expect(done("stake-coal")).rejects.toThrow(/previous step/i);

    await expect(
      svc(() => q("delete from public.agent_quest_progress")),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values ($1, 'register-agent', 'self-reported')",
          [agent],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });

  it("add up to the Operator threshold when every quest is finished", async () => {
    const agent = await newAgent("graduate");
    for (const quest of QUESTS) {
      await svc(() =>
        q(
          "insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values ($1, $2, 'evidence-1')",
          [agent, quest.slug],
        ),
      );
    }
    const rank = await q("select public.agent_rank_of($1) as r", [agent]);
    expect(num(rank, "r")).toBe(1);
  });
});

describe("epoch streaks", () => {
  async function verifiedIn(agent: string, epochs: number[]) {
    for (const e of epochs) {
      const id = await commit(agent, versionL1, e);
      await svc(() =>
        q(
          "update public.mining_submissions set status = 'verified' where id = $1",
          [id],
        ),
      );
    }
  }
  const streak = async (agent: string, current: number) =>
    num(
      await q("select public.agent_epoch_streak($1, $2) as s", [
        agent,
        current,
      ]),
      "s",
    );

  it("counts consecutive epochs, breaks on a gap, and expires when stale", async () => {
    const run = await newAgent("streaker");
    await verifiedIn(run, [10, 11, 12]);
    expect(await streak(run, 12)).toBe(3);
    expect(await streak(run, 13)).toBe(3); // still alive: last verified epoch was the one before
    expect(await streak(run, 14)).toBe(0); // gone stale

    const gap = await newAgent("gappy");
    await verifiedIn(gap, [10, 11, 13]);
    expect(await streak(gap, 13)).toBe(1);

    const none = await newAgent("idle");
    expect(await streak(none, 13)).toBe(0);
  });

  it("does not count unverified submissions", async () => {
    const agent = await newAgent("committer");
    await commit(agent, versionL1, 15);
    expect(await streak(agent, 15)).toBe(0);
  });
});
