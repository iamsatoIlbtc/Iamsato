import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb } from "./harness";

let db: PGlite;
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.close();
});

describe("level 1 challenge seed", () => {
  it("publishes four level 1 challenges, each with a published public version", async () => {
    const r = await as(db, { role: "anon" }, () =>
      db.query<{ slug: string; level: number; validator_ref: string }>(
        `select c.slug, c.level, v.validator_ref from public.challenges c
           join public.challenge_versions v on v.challenge_id = c.id
          where c.status = 'published' and v.published_at is not null order by c.slug`,
      ),
    );
    expect(r.rows).toEqual([
      { slug: "bay-schedule", level: 1, validator_ref: "ilbtc-l1@1" },
      { slug: "cargo-loading", level: 1, validator_ref: "ilbtc-l1@1" },
      { slug: "depot-runs", level: 1, validator_ref: "ilbtc-l1@1" },
      { slug: "relay-route", level: 1, validator_ref: "ilbtc-l1@1" },
    ]);
  });
  it("holds no hidden test data for level 1", async () => {
    const r = await db.query<{ n: number }>(
      "select count(*)::int as n from public.challenge_versions where hidden_config is not null",
    );
    expect(r.rows[0].n).toBe(0);
  });
  it("leaves the epoch engine off until a genesis time is set", async () => {
    const r = await as(db, { role: "anon" }, () =>
      db.query<{ value: unknown }>(
        "select value from public.protocol_settings where key = 'epoch_genesis_at'",
      ),
    );
    expect(r.rows[0].value).toBeNull();
  });
  it("accepts only a 32-byte hex epoch seed", async () => {
    await expect(
      db.query(
        "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, seed) values (1, now(), now() + interval '1 hour', 'open', 'nope')",
      ),
    ).rejects.toThrow(/check/i);
    await expect(
      db.query(
        `insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, seed) values (2, now(), now() + interval '1 hour', 'open', '${"a".repeat(64)}')`,
      ),
    ).resolves.toBeDefined();
  });
});
