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
