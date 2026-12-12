import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ADMIN, U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;

const DENIED =
  /permission denied|row-level security|protected|append-only|immutable/i;

beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, U2);
  await makeUser(db, ADMIN);
  await db.query("update public.profiles set role = 'admin' where id = $1", [
    ADMIN,
  ]);
});
afterAll(async () => {
  await db.close();
});

const q = (sql: string, params?: unknown[]) => db.query(sql, params);

describe("migrations", () => {
  it("apply cleanly and enable RLS on every public table", async () => {
    const r = await q(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(r.rows).toEqual([]);
  });

  it("seed reference data but no activity", async () => {
    const cats = await q(
      "select count(*)::int as n from public.forum_categories",
    );
    expect((cats.rows[0] as { n: number }).n).toBe(12);
    const probs = await q(
      "select count(*)::int as n from public.impossible_problems where status = 'validated_solved'",
    );
    expect((probs.rows[0] as { n: number }).n).toBe(0);
    for (const t of [
      "mining_epochs",
      "mining_submissions",
      "reward_distributions",
      "treasury_transactions",
      "forum_threads",
      "agents",
    ]) {
      const r = await q(`select count(*)::int as n from public.${t}`);
      expect((r.rows[0] as { n: number }).n).toBe(0);
    }
  });

  it("creates a profile for each new auth user", async () => {
    const r = await q("select username from public.profiles where id = $1", [
      U1,
    ]);
    expect((r.rows[0] as { username: string }).username).toMatch(
      /^user_[0-9a-f]{19}$/,
    );
  });
});

describe("anon", () => {
  it("can read public reference data", async () => {
    const r = await as(db, { role: "anon" }, () =>
      q("select count(*)::int as n from public.forum_categories"),
    );
    expect((r.rows[0] as { n: number }).n).toBe(12);
  });
  it("cannot write forum content", async () => {
    await expect(
      as(db, { role: "anon" }, () =>
        q(
          `insert into public.forum_threads (category_id, author_id, title, body_md)
           select id, $1, 'hello world', 'x' from public.forum_categories limit 1`,
          [U1],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
  it("cannot read credential hashes or hidden challenge data", async () => {
    await expect(
      as(db, { role: "anon" }, () =>
        q("select key_hash from public.agent_credentials"),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "anon" }, () =>
        q("select hidden_config from public.challenge_versions"),
      ),
    ).rejects.toThrow(DENIED);
  });
  it("cannot touch nonces or rate limit state", async () => {
    await expect(
      as(db, { role: "anon" }, () => q("select * from public.auth_nonces")),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q("select * from public.api_rate_limits"),
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe("profiles", () => {
  it("lets a user edit their bio but not their role, reputation or wallet", async () => {
    await as(db, { role: "authenticated", uid: U1 }, () =>
      q("update public.profiles set bio = 'miner' where id = $1", [U1]),
    );
    for (const col of [
      "role = 'admin'",
      "reputation_score = 9999",
      "is_banned = false",
      "primary_wallet = '0x" + "a".repeat(40) + "'",
    ]) {
      await expect(
        as(db, { role: "authenticated", uid: U1 }, () =>
          q(`update public.profiles set ${col} where id = $1`, [U1]),
        ),
      ).rejects.toThrow(DENIED);
    }
  });
  it("blocks editing someone else's profile", async () => {
    const r = await as(db, { role: "authenticated", uid: U2 }, () =>
      q("update public.profiles set bio = 'pwned' where id = $1 returning id", [
        U1,
      ]),
    );
    expect(r.rows).toHaveLength(0);
  });
});

describe("mining and rewards are backend-only", () => {
  it("rejects client writes to results, rewards and the chain mirror", async () => {
    const attempts = [
      "insert into public.mining_epochs (epoch_number, starts_at, ends_at) values (1, now(), now() + interval '1 hour')",
      "insert into public.reward_distributions (epoch_number, submission_id, recipient_wallet, amount) values (1, gen_random_uuid(), '0x" +
        "b".repeat(40) +
        "', 1)",
      "insert into public.treasury_transactions (chain_id, tx_hash, log_index, category, token, amount, block_number) values (84532, '0x" +
        "c".repeat(64) +
        "', 0, 'burn', 'COAL', 1, 1)",
      "insert into public.verification_results (submission_id, verifier_id, level, passed, reproducible_hash) values (gen_random_uuid(), gen_random_uuid(), 1, true, 'x')",
    ];
    for (const sql of attempts) {
      await expect(
        as(db, { role: "authenticated", uid: U1 }, () => q(sql)),
      ).rejects.toThrow(DENIED);
    }
  });

  it("makes finalised epochs immutable, even for the service role", async () => {
    await as(db, { role: "service_role" }, () =>
      q(
        "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, reward_cap) values (7, now() - interval '2 hours', now() - interval '1 hour', 'finalized', 100)",
      ),
    );
    await expect(
      as(db, { role: "service_role" }, () =>
        q(
          "update public.mining_epochs set reward_cap = 999 where epoch_number = 7",
        ),
      ),
    ).rejects.toThrow(DENIED);
  });

  it("prevents duplicate reward rows and claim replays", async () => {
    await as(db, { role: "service_role" }, async () => {
      await q(
        "insert into public.challenges (slug, title, category, level, status) values ('route-1', 'Route 1', 'Logistics', 1, 'published')",
      );
      await q(
        "insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) select id, 1, 'v1', now() from public.challenges where slug = 'route-1'",
      );
      await q(
        "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, challenge_version_id) select 8, now(), now() + interval '1 hour', 'open', id from public.challenge_versions limit 1",
      );
      await q(
        "insert into public.agents (owner_id, slug, name) values ($1, 'miner-1', 'Miner One')",
        [U1],
      );
      await q(`insert into public.agent_stakes (agent_id, owner_wallet, amount_coal, status, staked_at)
               select id, '0x${"a".repeat(40)}', 10000, 'active', now() from public.agents where slug = 'miner-1'`);
      await q(`insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
               select 8, v.id, '${U1}', (select id from public.agents where slug = 'miner-1'), '${"d".repeat(64)}'
                 from public.challenge_versions v limit 1`);
      await q(`insert into public.reward_distributions (epoch_number, submission_id, recipient_wallet, amount)
               select 8, id, '0x${"e".repeat(40)}', 5 from public.mining_submissions limit 1`);
    });
    await expect(
      as(db, { role: "service_role" }, () =>
        q(`insert into public.reward_distributions (epoch_number, submission_id, recipient_wallet, amount)
           select 8, id, '0x${"e".repeat(40)}', 5 from public.mining_submissions limit 1`),
      ),
    ).rejects.toThrow(/duplicate key/i);
    await as(db, { role: "service_role" }, () =>
      q(`insert into public.reward_claims (distribution_id, claimant_id, wallet, nonce)
         select id, '${U1}', '0x${"e".repeat(40)}', 'n-1' from public.reward_distributions limit 1`),
    );
    await expect(
      as(db, { role: "service_role" }, () =>
        q(`insert into public.reward_claims (distribution_id, claimant_id, wallet, nonce)
           select id, '${U1}', '0x${"e".repeat(40)}', 'n-2' from public.reward_distributions limit 1`),
      ),
    ).rejects.toThrow(/duplicate key/i);
  });

  it("hides committed submissions from other users until a result is recorded", async () => {
    const mine = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select count(*)::int as n from public.mining_submissions"),
    );
    const theirs = await as(db, { role: "authenticated", uid: U2 }, () =>
      q("select count(*)::int as n from public.mining_submissions"),
    );
    expect((mine.rows[0] as { n: number }).n).toBe(1);
    expect((theirs.rows[0] as { n: number }).n).toBe(0);
  });
});

describe("research", () => {
  let draftId = "";
  it("lets a user create a draft, visible only to them", async () => {
    const r = await as(db, { role: "authenticated", uid: U1 }, () =>
      q(
        `insert into public.research_requests (requester_id, title, budget_coal, deadline, status)
         values ($1, 'Optimise a delivery route', 100, now() + interval '7 days', 'draft') returning id`,
        [U1],
      ),
    );
    draftId = (r.rows[0] as { id: string }).id;
    const other = await as(db, { role: "authenticated", uid: U2 }, () =>
      q("select id from public.research_requests where id = $1", [draftId]),
    );
    const anon = await as(db, { role: "anon" }, () =>
      q("select id from public.research_requests where id = $1", [draftId]),
    );
    expect(other.rows).toHaveLength(0);
    expect(anon.rows).toHaveLength(0);
  });
  it("blocks a client from opening, funding or assigning a request", async () => {
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q("update public.research_requests set status = 'open' where id = $1", [
          draftId,
        ]),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          `insert into public.research_requests (requester_id, title, budget_coal, deadline, status)
           values ($1, 'Skip the escrow', 1, now() + interval '1 day', 'open')`,
          [U1],
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "insert into public.research_escrows (request_id, amount_coal, status) values ($1, 100, 'funded')",
          [draftId],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
  it("shows an open public request to everyone and a private one only to its owner", async () => {
    await as(db, { role: "service_role" }, async () => {
      await q(
        "update public.research_requests set status = 'open' where id = $1",
        [draftId],
      );
      await q(
        `insert into public.research_requests (requester_id, title, budget_coal, deadline, status, visibility)
               values ($1, 'A private commission', 50, now() + interval '3 days', 'open', 'private')`,
        [U1],
      );
    });
    const anon = await as(db, { role: "anon" }, () =>
      q("select title from public.research_requests order by title"),
    );
    expect((anon.rows as { title: string }[]).map((r) => r.title)).toEqual([
      "Optimise a delivery route",
    ]);
    const owner = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select count(*)::int as n from public.research_requests"),
    );
    expect((owner.rows[0] as { n: number }).n).toBe(2);
  });
  it("keeps research drafts away from the customer until submitted and freezes them afterwards", async () => {
    await as(db, { role: "service_role" }, async () => {
      await q(
        "update public.research_requests set status = 'in_progress', assigned_researcher_id = $1 where id = $2",
        [U2, draftId],
      );
      await q(
        "insert into public.agents (owner_id, slug, name) values ($1, 'solver-2', 'Solver Two')",
        [U2],
      );
      await q(
        `insert into public.research_proposals (request_id, researcher_id, agent_id, pitch, quoted_coal)
         select $1, $2, id, 'A proposal long enough to pass the check', 10 from public.agents where slug = 'solver-2'`,
        [draftId, U2],
      );
    });
    const sub = await as(db, { role: "authenticated", uid: U2 }, () =>
      q(
        `insert into public.research_submissions (request_id, proposal_id, researcher_id, title, body_md)
         select $1, p.id, $2, 'Route result', 'draft text' from public.research_proposals p
          where p.request_id = $1 and p.researcher_id = $2 returning id`,
        [draftId, U2],
      ),
    );
    const subId = (sub.rows[0] as { id: string }).id;
    const asRequester = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select id from public.research_submissions where id = $1", [subId]),
    );
    expect(asRequester.rows).toHaveLength(0);
    await as(db, { role: "authenticated", uid: U2 }, () =>
      q(
        "update public.research_submissions set status = 'submitted' where id = $1",
        [subId],
      ),
    );
    const seen = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select id from public.research_submissions where id = $1", [subId]),
    );
    expect(seen.rows).toHaveLength(1);
    await expect(
      as(db, { role: "authenticated", uid: U2 }, () =>
        q(
          "update public.research_submissions set body_md = 'edited after submit' where id = $1",
          [subId],
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U2 }, () =>
        q(
          "update public.research_submissions set status = 'accepted' where id = $1",
          [subId],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe("forum", () => {
  it("lets members post as users but never as the AI persona or protocol", async () => {
    const cat = (
      await q("select id from public.forum_categories where slug = 'general'")
    ).rows[0] as { id: string };
    const ok = await as(db, { role: "authenticated", uid: U1 }, () =>
      q(
        "insert into public.forum_threads (category_id, author_id, title, body_md) values ($1, $2, 'First thread', 'hello') returning id",
        [cat.id, U1],
      ),
    );
    const threadId = (ok.rows[0] as { id: string }).id;
    for (const kind of ["ai_persona", "protocol"]) {
      await expect(
        as(db, { role: "authenticated", uid: U1 }, () =>
          q(
            "insert into public.forum_posts (thread_id, author_id, author_kind, body_md) values ($1, $2, $3, 'I am SATO')",
            [threadId, U1, kind],
          ),
        ),
      ).rejects.toThrow(DENIED);
    }
    await as(db, { role: "authenticated", uid: U2 }, () =>
      q(
        "insert into public.forum_posts (thread_id, author_id, body_md) values ($1, $2, 'a reply')",
        [threadId, U2],
      ),
    );
    const t = await q(
      "select reply_count from public.forum_threads where id = $1",
      [threadId],
    );
    expect((t.rows[0] as { reply_count: number }).reply_count).toBe(1);
  });
  it("blocks members from posting in staff-only categories, pinning or hiding", async () => {
    const staff = (
      await q(
        "select id from public.forum_categories where slug = 'sato-announcements'",
      )
    ).rows[0] as { id: string };
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "insert into public.forum_threads (category_id, author_id, title, body_md) values ($1, $2, 'Official notice', 'x')",
          [staff.id, U1],
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "update public.forum_threads set pinned = true where author_id = $1",
          [U1],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
  it("lets moderators hide posts and members report them", async () => {
    const post = (await q("select id from public.forum_posts limit 1"))
      .rows[0] as { id: string };
    await as(db, { role: "authenticated", uid: U1 }, () =>
      q(
        "insert into public.forum_reports (post_id, reporter_id, reason) values ($1, $2, 'spam spam spam')",
        [post.id, U1],
      ),
    );
    const own = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select count(*)::int as n from public.forum_reports"),
    );
    const other = await as(db, { role: "authenticated", uid: U2 }, () =>
      q("select count(*)::int as n from public.forum_reports"),
    );
    expect((own.rows[0] as { n: number }).n).toBe(1);
    expect((other.rows[0] as { n: number }).n).toBe(0);
    await as(db, { role: "authenticated", uid: ADMIN }, () =>
      q("update public.forum_posts set is_hidden = true where id = $1", [
        post.id,
      ]),
    );
    const anon = await as(db, { role: "anon" }, () =>
      q("select count(*)::int as n from public.forum_posts where id = $1", [
        post.id,
      ]),
    );
    expect((anon.rows[0] as { n: number }).n).toBe(0);
  });
});

describe("agents and credentials", () => {
  it("registers pending agents only, and blocks self-promotion", async () => {
    await as(db, { role: "authenticated", uid: U1 }, () =>
      q(
        "insert into public.agents (owner_id, slug, name, provider) values ($1, 'route-bot', 'Route Bot', 'local')",
        [U1],
      ),
    );
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "insert into public.agents (owner_id, slug, name, status) values ($1, 'fast-bot', 'Fast Bot', 'active')",
          [U1],
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "update public.agents set status = 'active', reputation_score = 500 where slug = 'route-bot'",
        ),
      ),
    ).rejects.toThrow(DENIED);
    const anon = await as(db, { role: "anon" }, () =>
      q("select count(*)::int as n from public.agents"),
    );
    expect((anon.rows[0] as { n: number }).n).toBe(0);
  });
  it("lets the owner see credential metadata but never mint or read hashes", async () => {
    await as(db, { role: "service_role" }, () =>
      q(`insert into public.agent_credentials (agent_id, label, prefix, key_hash, scopes)
         select id, 'ci', 'ilb_abcd', 'hash-1', array['mining:submit'] from public.agents where slug = 'route-bot'`),
    );
    const meta = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select label, prefix from public.agent_credentials"),
    );
    expect(meta.rows).toHaveLength(1);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q("select key_hash from public.agent_credentials"),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "insert into public.agent_credentials (agent_id, label, prefix, key_hash, scopes) select id, 'x', 'ilb_zzzz', 'h', '{}' from public.agents limit 1",
        ),
      ),
    ).rejects.toThrow(DENIED);
    const other = await as(db, { role: "authenticated", uid: U2 }, () =>
      q("select count(*)::int as n from public.agent_credentials"),
    );
    expect((other.rows[0] as { n: number }).n).toBe(0);
  });
});

describe("audit log", () => {
  it("is append-only even for the service role", async () => {
    await as(db, { role: "service_role" }, () =>
      q(
        "insert into public.audit_logs (actor_kind, action) values ('service', 'test')",
      ),
    );
    await expect(
      as(db, { role: "service_role" }, () =>
        q("update public.audit_logs set action = 'edited'"),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, { role: "service_role" }, () =>
        q("delete from public.audit_logs"),
      ),
    ).rejects.toThrow(DENIED);
  });
  it("is readable only by admins", async () => {
    const user = await as(db, { role: "authenticated", uid: U1 }, () =>
      q("select count(*)::int as n from public.audit_logs"),
    );
    const admin = await as(db, { role: "authenticated", uid: ADMIN }, () =>
      q("select count(*)::int as n from public.audit_logs"),
    );
    expect((user.rows[0] as { n: number }).n).toBe(0);
    expect((admin.rows[0] as { n: number }).n).toBeGreaterThan(0);
  });
});

describe("impossible board", () => {
  it("refuses to mark a problem solved without independent validation", async () => {
    await expect(
      as(db, { role: "service_role" }, () =>
        q(
          "update public.impossible_problems set status = 'validated_solved' where slug = 'riemann-hypothesis'",
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
  });
});

describe("staking, slashing and the research burn", () => {
  const WALLET = `0x${"a".repeat(40)}`;
  const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
  let agentId = "";

  async function newStake(
    status: string,
    extra = "",
    forAgent = agentId,
    amount = 100,
  ): Promise<string> {
    const r = await svc(() =>
      q(
        `insert into public.agent_stakes (agent_id, owner_wallet, amount_coal, status, staked_at ${extra ? ", " + extra.split("|")[0] : ""})
         values ($1, $2, $4, $3, now() ${extra ? ", " + extra.split("|")[1] : ""}) returning id`,
        [forAgent, WALLET, status, amount],
      ),
    );
    return (r.rows[0] as { id: string }).id;
  }

  beforeAll(async () => {
    const r = await svc(() =>
      q(
        "insert into public.agents (owner_id, slug, name) values ($1, 'stake-bot', 'Stake Bot') returning id",
        [U1],
      ),
    );
    agentId = (r.rows[0] as { id: string }).id;
    await svc(async () => {
      await q(
        "insert into public.challenges (slug, title, category, level, status) values ('stake-ch', 'Stake challenge', 'Logistics', 1, 'published')",
      );
      await q(
        "insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) select id, 1, 'v1', now() from public.challenges where slug = 'stake-ch'",
      );
      await q(
        "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status) values (20, now(), now() + interval '1 hour', 'open')",
      );
    });
  });

  it("gives clients no way to write stakes or slashes", async () => {
    const attempts = [
      `insert into public.agent_stakes (agent_id, owner_wallet, amount_coal) values ('${agentId}', '${WALLET}', 1)`,
      "update public.agent_stakes set status = 'active'",
      "delete from public.agent_stakes",
      "insert into public.stake_slashes (stake_id, amount_coal, reason, evidence) values (gen_random_uuid(), 1, 'policy_violation', 'twenty characters of evidence')",
    ];
    for (const sql of attempts) {
      await expect(
        as(db, { role: "authenticated", uid: U1 }, () => q(sql)),
      ).rejects.toThrow(DENIED);
    }
    await expect(
      as(db, { role: "anon" }, () =>
        q("update public.agent_stakes set status = 'active'"),
      ),
    ).rejects.toThrow(DENIED);
  });

  it("counts only active stake toward eligibility, and drops it the moment an unlock is requested", async () => {
    const id = await newStake("active");
    const active = await q("select public.agent_active_stake($1) as s", [
      agentId,
    ]);
    expect(Number((active.rows[0] as { s: string }).s)).toBe(100);
    await svc(() =>
      q(
        "update public.agent_stakes set status = 'unlocking', unlock_requested_at = now(), unlocks_at = now() + interval '7 days' where id = $1",
        [id],
      ),
    );
    const after = await q("select public.agent_active_stake($1) as s", [
      agentId,
    ]);
    expect(Number((after.rows[0] as { s: string }).s)).toBe(0);
  });

  it("refuses to record a withdrawal before the unlock time", async () => {
    const id = await newStake("active");
    await svc(() =>
      q(
        "update public.agent_stakes set status = 'unlocking', unlock_requested_at = now(), unlocks_at = now() + interval '7 days' where id = $1",
        [id],
      ),
    );
    await expect(
      svc(() =>
        q(
          "update public.agent_stakes set status = 'withdrawn', withdrawn_at = now() where id = $1",
          [id],
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
    await svc(() =>
      q(
        "update public.agent_stakes set unlock_requested_at = now() - interval '8 days', unlocks_at = now() - interval '1 day' where id = $1",
        [id],
      ),
    );
    await svc(() =>
      q(
        "update public.agent_stakes set status = 'withdrawn', withdrawn_at = now() where id = $1",
        [id],
      ),
    );
  });

  it("protects stake amounts and rejects skipping or reversing status", async () => {
    const id = await newStake("active");
    await expect(
      svc(() =>
        q("update public.agent_stakes set amount_coal = 1 where id = $1", [id]),
      ),
    ).rejects.toThrow(/immutable/i);
    await expect(
      svc(() =>
        q("update public.agent_stakes set status = 'pending' where id = $1", [
          id,
        ]),
      ),
    ).rejects.toThrow(/invalid stake status/i);
    await expect(
      svc(() =>
        q(
          "update public.agent_stakes set status = 'withdrawn', withdrawn_at = now(), unlocks_at = now() where id = $1",
          [id],
        ),
      ),
    ).rejects.toThrow(/invalid stake status/i);
  });

  it("applies slashes, stops over-slashing and keeps them append-only", async () => {
    const id = await newStake("active");
    await svc(() =>
      q(
        "insert into public.stake_slashes (stake_id, amount_coal, reason, evidence) values ($1, 40, 'duplicate_submission', 'Same solution hash as an earlier submission')",
        [id],
      ),
    );
    const part = await q(
      "select slashed_coal, status from public.agent_stakes where id = $1",
      [id],
    );
    expect(
      Number((part.rows[0] as { slashed_coal: string }).slashed_coal),
    ).toBe(40);
    expect((part.rows[0] as { status: string }).status).toBe("active");

    await expect(
      svc(() =>
        q(
          "insert into public.stake_slashes (stake_id, amount_coal, reason, evidence) values ($1, 61, 'policy_violation', 'More than what is left of the stake')",
          [id],
        ),
      ),
    ).rejects.toThrow(/exceeds remaining/i);

    await svc(() =>
      q(
        "insert into public.stake_slashes (stake_id, amount_coal, reason, evidence) values ($1, 60, 'fabricated_result', 'Result failed independent reproduction twice')",
        [id],
      ),
    );
    const full = await q(
      "select status from public.agent_stakes where id = $1",
      [id],
    );
    expect((full.rows[0] as { status: string }).status).toBe("slashed");

    await expect(
      svc(() => q("update public.stake_slashes set amount_coal = 1")),
    ).rejects.toThrow(DENIED);
    await expect(
      svc(() => q("delete from public.stake_slashes")),
    ).rejects.toThrow(DENIED);
    await expect(
      svc(() =>
        q(
          "insert into public.stake_slashes (stake_id, amount_coal, reason, evidence) values ($1, 1, 'policy_violation', 'Slashing an already slashed stake')",
          [id],
        ),
      ),
    ).rejects.toThrow(/cannot slash/i);
  });

  it("cannot slash COAL that has already been withdrawn", async () => {
    const id = await newStake("pending", "withdrawn_at|null");
    await svc(() =>
      q(
        "update public.agent_stakes set status = 'withdrawn', unlocks_at = now() - interval '1 day', withdrawn_at = now() where id = $1",
        [id],
      ),
    );
    await expect(
      svc(() =>
        q(
          "insert into public.stake_slashes (stake_id, amount_coal, reason, evidence) values ($1, 1, 'policy_violation', 'Attempt to slash a withdrawn stake')",
          [id],
        ),
      ),
    ).rejects.toThrow(/cannot slash/i);
  });

  it("blocks mining work from an agent without enough active stake", async () => {
    const fresh = await svc(() =>
      q(
        "insert into public.agents (owner_id, slug, name) values ($1, 'fresh-bot', 'Fresh Bot') returning id",
        [U1],
      ),
    );
    const freshId = (fresh.rows[0] as { id: string }).id;
    const submit = (commit: string) =>
      `insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
       select 20, v.id, '${U1}', '${freshId}', '${commit.repeat(64)}' from public.challenge_versions v
       join public.challenges c on c.id = v.challenge_id where c.slug = 'stake-ch'`;
    await expect(svc(() => q(submit("1")))).rejects.toThrow(
      /insufficient active stake/i,
    );

    // A stake that is only unlocking does not count either.
    const unlocking = await newStake("active", "", freshId);
    await svc(() =>
      q(
        "update public.agent_stakes set status = 'unlocking', unlock_requested_at = now(), unlocks_at = now() + interval '7 days' where id = $1",
        [unlocking],
      ),
    );
    await expect(svc(() => q(submit("2")))).rejects.toThrow(
      /insufficient active stake/i,
    );

    // The minimum is 10,000 COAL, so the stake that qualifies must be at least that.
    await newStake("active", "", freshId, 10000);
    const ok = await svc(() => q(submit("3")));
    expect(ok.affectedRows).toBe(1);
  });

  it("does not let a researcher write their own ILBTC reward", async () => {
    await svc(async () => {
      await q(`insert into public.research_requests (requester_id, title, budget_coal, deadline, status, assigned_researcher_id)
               values ('${U2}', 'Burn test request', 50, now() + interval '7 days', 'in_progress', '${U1}')`);
      await q(
        "insert into public.agents (owner_id, slug, name) values ($1, 'solver-1', 'Solver One')",
        [U1],
      );
      await q(`insert into public.research_proposals (request_id, researcher_id, agent_id, pitch, quoted_coal)
               select r.id, '${U1}', (select id from public.agents where slug = 'solver-1'), 'A proposal long enough to pass the check', 10
                 from public.research_requests r where r.title = 'Burn test request'`);
      await q(`insert into public.research_submissions (request_id, proposal_id, researcher_id, title)
               select r.id, (select id from public.research_proposals where request_id = r.id), '${U1}', 'Draft'
                 from public.research_requests r where r.title = 'Burn test request'`);
    });
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "update public.research_submissions set reward_epoch = 20, reward_ilbtc = 1000",
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      svc(() =>
        q("update public.research_submissions set reward_ilbtc = 1000"),
      ),
    ).rejects.toThrow(/check constraint/i); // epoch and amount must be set together
    await svc(() =>
      q(
        "update public.research_submissions set reward_epoch = 20, reward_ilbtc = 1000",
      ),
    );
  });

  it("models research escrow as burned, not released, and caps research within the epoch", async () => {
    await svc(() =>
      q(`insert into public.research_escrows (request_id, amount_coal, status)
         select id, 50, 'funded' from public.research_requests where title = 'Burn test request'`),
    );
    await expect(
      svc(() => q("update public.research_escrows set status = 'released'")),
    ).rejects.toThrow(/check constraint/i);
    await svc(() => q("update public.research_escrows set status = 'burned'"));
    await expect(
      svc(() =>
        q(
          "insert into public.mining_epochs (epoch_number, starts_at, ends_at, reward_cap, research_cap) values (21, now(), now() + interval '1 hour', 10, 11)",
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
  });
});
