import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;
const WALLET = `0x${"b".repeat(40)}`;
const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
const q = (sql: string, params?: unknown[]) => db.query(sql, params);
const count = async (sql: string, params?: unknown[]) =>
  ((await q(sql, params)).rows[0] as { n: number }).n;

beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, U2);
});
afterAll(async () => {
  await db.close();
});

/** A full account: wallet, agent, credential, quest, XP, mining history and a stake. */
async function populate(
  owner: string,
  tag: string,
  stakeStatus: "active" | "withdrawn",
) {
  await q(
    "insert into public.wallets (profile_id, address, is_primary, verified_at) values ($1, $2, true, now())",
    [owner, `0x${tag.repeat(40)}`],
  );
  const agent = (
    await q(
      "insert into public.agents (owner_id, slug, name, status) values ($1, $2, $2, 'active') returning id",
      [owner, `agent-${tag}`],
    )
  ).rows[0] as { id: string };
  await q(
    "insert into public.agent_credentials (agent_id, label, prefix, key_hash, scopes) values ($1, 'k', $2, $3, '{mining:submit}')",
    [agent.id, `ilb_${tag.repeat(8)}`, tag.repeat(64)],
  );
  await q(
    "insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values ($1, 'register-agent', 'test')",
    [agent.id],
  );
  const stake = (
    await q(
      "insert into public.agent_stakes (agent_id, owner_wallet, amount_coal, status, staked_at) values ($1, $2, 10000, 'active', now()) returning id",
      [agent.id, WALLET],
    )
  ).rows[0] as { id: string };
  await q(
    "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status) values ($1, now(), now() + interval '1 hour', 'open')",
    [tag === "c" ? 1 : 2],
  );
  await q(
    "insert into public.challenges (slug, title, category, level, status) values ($1, $1, 'Logistics', 1, 'published')",
    [`erase-${tag}`],
  );
  await q(
    "insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) select id, 1, 'v1', now() from public.challenges where slug = $1",
    [`erase-${tag}`],
  );
  await q(
    `insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
     select $1, v.id, $2, $3, $4 from public.challenge_versions v join public.challenges c on c.id = v.challenge_id where c.slug = $5`,
    [tag === "c" ? 1 : 2, owner, agent.id, tag.repeat(64), `erase-${tag}`],
  );
  if (stakeStatus === "withdrawn") {
    await q(
      "update public.agent_stakes set status = 'unlocking', unlock_requested_at = now() - interval '8 days', unlocks_at = now() - interval '1 day' where id = $1",
      [stake.id],
    );
    await q(
      "update public.agent_stakes set status = 'withdrawn', withdrawn_at = now() where id = $1",
      [stake.id],
    );
  }
  return { agentId: agent.id, stakeId: stake.id };
}

describe("erase_account", () => {
  it("refuses while COAL is staked, and removes nothing", async () => {
    await svc(() => populate(U1, "c", "active"));
    await expect(
      svc(() => q("select public.erase_account($1)", [U1])),
    ).rejects.toThrow(/ACCOUNT_HOLDS stakes=1/);
    expect(
      await count("select count(*)::int as n from auth.users where id = $1", [
        U1,
      ]),
    ).toBe(1);
    expect(
      await count(
        "select count(*)::int as n from public.agents where owner_id = $1",
        [U1],
      ),
    ).toBe(1);
  });

  it("refuses while a research request is open", async () => {
    await q(
      `insert into public.research_requests (requester_id, title, budget_coal, deadline, status)
       values ($1, 'Open request', 10, now() + interval '7 days', 'open')`,
      [U1],
    );
    await expect(
      svc(() => q("select public.erase_account($1)", [U1])),
    ).rejects.toThrow(/ACCOUNT_HOLDS stakes=1 escrows=0 requests=1/);
    await q("delete from public.research_requests where requester_id = $1", [
      U1,
    ]);
  });

  it("erases a person who has XP, history and a withdrawn stake", async () => {
    // Withdraw the stake first, as a real user would have to.
    await q(
      "update public.agent_stakes set status = 'unlocking', unlock_requested_at = now() - interval '8 days', unlocks_at = now() - interval '1 day' where agent_id in (select id from public.agents where owner_id = $1)",
      [U1],
    );
    await q(
      "update public.agent_stakes set status = 'withdrawn', withdrawn_at = now() where agent_id in (select id from public.agents where owner_id = $1)",
      [U1],
    );
    expect(
      await count(
        "select count(*)::int as n from public.reputation_events where agent_id in (select id from public.agents where owner_id = $1)",
        [U1],
      ),
    ).toBeGreaterThan(0);

    const r = await svc(() => q("select public.erase_account($1) as r", [U1]));
    expect(
      (r.rows[0] as { r: { erased: boolean; agents_removed: number } }).r,
    ).toEqual({
      erased: true,
      agents_removed: 1,
    });

    for (const [table, col] of [
      ["auth.users", "id"],
      ["public.profiles", "id"],
      ["public.wallets", "profile_id"],
      ["public.agents", "owner_id"],
    ] as const)
      expect(
        await count(
          `select count(*)::int as n from ${table} where ${col} = $1`,
          [U1],
        ),
      ).toBe(0);
    expect(
      await count("select count(*)::int as n from public.agent_credentials"),
    ).toBe(0);
    expect(
      await count("select count(*)::int as n from public.agent_quest_progress"),
    ).toBe(0);
    expect(
      await count("select count(*)::int as n from public.reputation_events"),
    ).toBe(0);
    expect(
      await count("select count(*)::int as n from public.agent_stakes"),
    ).toBe(0);
  });

  it("keeps protocol history but detaches it from the person", async () => {
    const s = (
      await q("select submitter_id, agent_id from public.mining_submissions")
    ).rows as {
      submitter_id: string | null;
      agent_id: string | null;
    }[];
    expect(s).toHaveLength(1);
    expect(s[0]).toEqual({ submitter_id: null, agent_id: null });
  });

  it("writes an audit record that holds no personal data", async () => {
    const a = (
      await q(
        "select actor_id, actor_kind, details from public.audit_logs where action = 'account_erased'",
      )
    ).rows as {
      actor_id: string | null;
      actor_kind: string;
      details: object;
    }[];
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      actor_id: null,
      actor_kind: "system",
      details: { agents_removed: 1 },
    });
    expect(JSON.stringify(a[0])).not.toContain("@");
  });

  it("leaves other accounts untouched", async () => {
    await svc(() => populate(U2, "d", "active"));
    expect(
      await count(
        "select count(*)::int as n from public.agents where owner_id = $1",
        [U2],
      ),
    ).toBe(1);
    expect(
      await count("select count(*)::int as n from public.agent_quest_progress"),
    ).toBe(1);
  });

  it("is not callable by clients", async () => {
    for (const actor of [
      { role: "anon" as const },
      { role: "authenticated" as const, uid: U2 },
    ])
      await expect(
        as(db, actor, () => q("select public.erase_account($1)", [U2])),
      ).rejects.toThrow(/permission denied/i);
  });

  it("reports an unknown account", async () => {
    await expect(
      svc(() =>
        q(
          "select public.erase_account('00000000-0000-4000-8000-0000000000ee')",
        ),
      ),
    ).rejects.toThrow(/no such account/);
  });
});

describe("the ledgers stay append-only everywhere else", () => {
  it("still refuses direct deletes and updates, even for the backend", async () => {
    for (const sql of [
      "delete from public.reputation_events",
      "delete from public.agent_quest_progress",
      "update public.agent_quest_progress set evidence_ref = 'edited'",
      "delete from public.audit_logs",
    ])
      await expect(svc(() => q(sql))).rejects.toThrow(/append-only/i);
  });
  it("cannot be unlocked by a client setting the flag", async () => {
    await expect(
      as(db, { role: "authenticated", uid: U2 }, async () => {
        await q("select set_config('ilbtc.erasing_account', 'on', true)");
        return q("delete from public.reputation_events");
      }),
    ).rejects.toThrow(/permission denied|append-only/i);
  });
});

describe("rules that used to be NOT NULL", () => {
  it("still refuse a missing person or agent on new work", async () => {
    await expect(
      svc(() =>
        q(
          `insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
           select 2, v.id, null, null, repeat('9', 64) from public.challenge_versions v limit 1`,
        ),
      ),
    ).rejects.toThrow(/not-null|insufficient|agent/i);
  });
  it("cannot be nulled by an ordinary update", async () => {
    await expect(
      svc(() => q("update public.mining_submissions set submitter_id = null")),
    ).rejects.toThrow(/not-null/i);
  });
});

describe("deletion cascade review", () => {
  it("leaves only agent_stakes able to block removing a profile or agent", async () => {
    const r = await q(
      `select con.conrelid::regclass::text as tbl, con.conname
         from pg_constraint con
        where con.contype = 'f'
          and con.confrelid in ('public.profiles'::regclass, 'public.agents'::regclass)
          and con.confdeltype in ('a', 'r')`,
    );
    expect((r.rows as { tbl: string }[]).map((x) => x.tbl)).toEqual([
      "agent_stakes",
    ]);
  });
});
