import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;
const NIL = "00000000-0000-4000-8000-0000000000ff";
const DENIED = /permission denied/i;

beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, U2);
});
afterAll(async () => {
  await db.close();
});

describe("definer helpers that take an agent id", () => {
  const calls = [
    `select public.agent_active_stake('${NIL}')`,
    `select public.agent_rank_of('${NIL}')`,
    `select public.agent_epoch_streak('${NIL}', 1)`,
  ];
  for (const sql of calls) {
    it(`cannot be called by anon or a signed-in user: ${sql.slice(7, 40)}`, async () => {
      await expect(
        as(db, { role: "anon" }, () => db.query(sql)),
      ).rejects.toThrow(DENIED);
      await expect(
        as(db, { role: "authenticated", uid: U1 }, () => db.query(sql)),
      ).rejects.toThrow(DENIED);
    });
    it(`still works for the backend: ${sql.slice(7, 40)}`, async () => {
      await expect(
        as(db, { role: "service_role" }, () => db.query(sql)),
      ).resolves.toBeDefined();
    });
  }
});

describe("definer helpers that policies rely on", () => {
  it("stay callable and only describe the caller", async () => {
    for (const fn of ["is_admin", "is_moderator", "is_not_banned"]) {
      const r = await as(db, { role: "authenticated", uid: U1 }, () =>
        db.query(`select public.${fn}() as v`),
      );
      expect(typeof (r.rows[0] as { v: boolean }).v).toBe("boolean");
    }
    const anon = await as(db, { role: "anon" }, () =>
      db.query("select public.is_admin() as v"),
    );
    expect((anon.rows[0] as { v: boolean }).v).toBe(false);
  });
});

describe("backend-only tables", () => {
  for (const t of ["auth_nonces", "api_rate_limits"]) {
    it(`${t} is closed to clients`, async () => {
      for (const actor of [
        { role: "anon" } as const,
        { role: "authenticated", uid: U1 } as const,
      ]) {
        await expect(
          as(db, actor, () => db.query(`select * from public.${t}`)),
        ).rejects.toThrow(DENIED);
        await expect(
          as(db, actor, () => db.query(`delete from public.${t}`)),
        ).rejects.toThrow(DENIED);
      }
    });
  }
});

describe("backend role without Supabase default privileges", () => {
  it("can use every public table, and clients keep only what the policies grant", async () => {
    const bare = await freshDb({ defaultGrants: false });
    try {
      const r = await bare.query(`
        select count(*)::int as tables,
               count(*) filter (where has_table_privilege('service_role', c.oid, 'select'))::int as svc_select,
               count(*) filter (where has_table_privilege('service_role', c.oid, 'insert'))::int as svc_insert,
               count(*) filter (where has_table_privilege('anon', c.oid, 'insert'))::int as anon_insert,
               count(*) filter (where has_table_privilege('authenticated', c.oid, 'delete'))::int as auth_delete
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r'`);
      const row = r.rows[0] as Record<string, number>;
      expect(row.tables).toBeGreaterThan(30);
      expect(row.svc_select).toBe(row.tables);
      expect(row.svc_insert).toBe(row.tables);
      expect(row.anon_insert).toBe(0);
      const wallets = await bare.query(
        "select has_table_privilege('authenticated', 'public.wallets', 'insert') as w",
      );
      expect((wallets.rows[0] as { w: boolean }).w).toBe(false);
    } finally {
      await bare.close();
    }
  });
});

describe("rate_limit_hit", () => {
  const hit = (bucket: string, max: number) =>
    as(db, { role: "service_role" }, async () => {
      const r = await db.query(
        "select public.rate_limit_hit($1, 3600, $2) as ok",
        [bucket, max],
      );
      return (r.rows[0] as { ok: boolean }).ok;
    });

  it("allows up to the limit in a window, then refuses", async () => {
    expect([
      await hit("t1", 2),
      await hit("t1", 2),
      await hit("t1", 2),
    ]).toEqual([true, true, false]);
  });
  it("keeps buckets independent", async () => {
    expect(await hit("t2", 1)).toBe(true);
    expect(await hit("t3", 1)).toBe(true);
    expect(await hit("t2", 1)).toBe(false);
  });
  it("rejects nonsense arguments", async () => {
    await expect(
      as(db, { role: "service_role" }, () =>
        db.query("select public.rate_limit_hit('x', 0, 5)"),
      ),
    ).rejects.toThrow(/invalid rate limit/);
  });
  it("cannot be called by clients", async () => {
    for (const actor of [
      { role: "anon" } as const,
      { role: "authenticated", uid: U1 } as const,
    ])
      await expect(
        as(db, actor, () =>
          db.query("select public.rate_limit_hit('x', 60, 5)"),
        ),
      ).rejects.toThrow(DENIED);
  });
});
