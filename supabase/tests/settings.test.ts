import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ADMIN, U1, as, freshDb, makeUser } from "./harness";

let db: PGlite;
beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, ADMIN);
  await db.query("update public.profiles set role = 'admin' where id = $1", [
    ADMIN,
  ]);
});
afterAll(async () => {
  await db.close();
});

const value = (key: string) =>
  db
    .query<{ value: unknown }>(
      "select value from public.protocol_settings where key = $1",
      [key],
    )
    .then((r) => r.rows[0].value);
const admin = <T>(fn: () => Promise<T>) =>
  as(db, { role: "authenticated", uid: ADMIN }, fn);
const user = <T>(fn: () => Promise<T>) =>
  as(db, { role: "authenticated", uid: U1 }, fn);

describe("minimum agent stake", () => {
  it("defaults to 10,000 COAL", async () => {
    expect(Number(await value("min_agent_stake_coal"))).toBe(10000);
  });
  it("can be changed by an admin, and the change is audited with who made it", async () => {
    await admin(() =>
      db.query(
        "update public.protocol_settings set value = '2500'::jsonb where key = 'min_agent_stake_coal'",
      ),
    );
    expect(Number(await value("min_agent_stake_coal"))).toBe(2500);
    const log = await db.query<{
      actor_id: string;
      actor_kind: string;
      details: { old: number; new: number };
    }>(
      "select actor_id, actor_kind, details from public.audit_logs where action = 'protocol_setting_changed' and target_id = 'min_agent_stake_coal' order by id desc limit 1",
    );
    expect(log.rows[0]).toMatchObject({
      actor_id: ADMIN,
      actor_kind: "admin",
      details: { old: 10000, new: 2500 },
    });
    const by = await db.query<{ updated_by: string }>(
      "select updated_by from public.protocol_settings where key = 'min_agent_stake_coal'",
    );
    expect(by.rows[0].updated_by).toBe(ADMIN);
  });
  it("cannot be changed by an ordinary user or an anonymous visitor", async () => {
    await expect(
      user(() =>
        db.query(
          "update public.protocol_settings set value = '1'::jsonb where key = 'min_agent_stake_coal'",
        ),
      ),
    ).resolves.toMatchObject({ affectedRows: 0 });
    await expect(
      as(db, { role: "anon" }, () =>
        db.query(
          "update public.protocol_settings set value = '1'::jsonb where key = 'min_agent_stake_coal'",
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    expect(Number(await value("min_agent_stake_coal"))).toBe(2500);
  });
  it("refuses values that would break the mining gate", async () => {
    for (const bad of [
      "'\"lots\"'::jsonb",
      "'-1'::jsonb",
      "'2000000000'::jsonb",
      "'null'::jsonb",
    ]) {
      await expect(
        admin(() =>
          db.query(
            `update public.protocol_settings set value = ${bad} where key = 'min_agent_stake_coal'`,
          ),
        ),
      ).rejects.toThrow(/min_agent_stake_coal/);
    }
    expect(Number(await value("min_agent_stake_coal"))).toBe(2500);
  });
  it("lets an admin touch only the stake settings, and only their value", async () => {
    await expect(
      admin(() =>
        db.query(
          "update public.protocol_settings set value = '7'::jsonb where key = 'research_emission_share_bps'",
        ),
      ),
    ).resolves.toMatchObject({ affectedRows: 0 });
    await expect(
      admin(() =>
        db.query(
          "update public.protocol_settings set is_public = false where key = 'min_agent_stake_coal'",
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      admin(() =>
        db.query(
          "update public.protocol_settings set value = '604800'::jsonb where key = 'stake_unlock_seconds'",
        ),
      ),
    ).resolves.toBeDefined();
  });
});
