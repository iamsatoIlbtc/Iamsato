import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;
const WALLET = `0x${"a".repeat(40)}`;
const q = (sql: string, params?: unknown[]) => db.query(sql, params);
const svc = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);
const hex = (n: number) => n.toString(16).padStart(64, "0");
const H = (c: string) => c.repeat(64);

let version = "";
let verifier = "";
let seq = 0;

async function agent(slug: string, owner = U1, stake = 10000): Promise<string> {
  const r = await svc(() =>
    q(
      "insert into public.agents (owner_id, slug, name) values ($1, $2, $2) returning id",
      [owner, slug],
    ),
  );
  const id = (r.rows[0] as { id: string }).id;
  await svc(() =>
    q("update public.agents set status = 'active' where id = $1", [id]),
  );
  if (stake > 0)
    await svc(() =>
      q(
        "insert into public.agent_stakes (agent_id, owner_wallet, amount_coal, status, staked_at) values ($1, $2, $3, 'active', now())",
        [id, WALLET, stake],
      ),
    );
  return id;
}

const commit = (a: string, c = hex(++seq), max = 5, epoch = 1) =>
  svc(() =>
    q("select public.commit_submission($1, $2, $3, $4) as r", [
      a,
      epoch,
      c,
      max,
    ]),
  );

/** A submission placed in an epoch that has already ended, as if committed while it was open. */
async function committed(
  a: string,
  epoch: number,
  createdAgo: string,
): Promise<string> {
  const r = await svc(() =>
    q(
      `insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment, created_at)
       values ($1, $2, $3, $4, $5, now() - $6::interval) returning id`,
      [epoch, version, U1, a, hex(++seq), createdAgo],
    ),
  );
  return (r.rows[0] as { id: string }).id;
}

const reveal = (
  id: string,
  a: string,
  hash: string,
  valid = true,
  score = 5,
  windowSecs = 7200,
) =>
  svc(() =>
    q(
      "select public.finalize_reveal($1,$2,$3,$4,$5,$6,'{}'::jsonb,$7,$8,$9) as r",
      [id, a, hash, "inline", valid, score, verifier, H("e"), windowSecs],
    ),
  );

const status = async (id: string) =>
  (
    (
      await q("select status from public.mining_submissions where id = $1", [
        id,
      ])
    ).rows[0] as { status: string }
  ).status;

beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, U2);
  await svc(async () => {
    await q(
      "insert into public.challenges (slug, title, category, level, status) values ('mp-l1', 'mp', 'Logistics', 1, 'published')",
    );
    await q(
      "insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) select id, 1, 'v1', now() from public.challenges where slug = 'mp-l1'",
    );
  });
  version = (
    (await q("select id from public.challenge_versions limit 1")).rows[0] as {
      id: string;
    }
  ).id;
  verifier = (
    (await q("select id from public.verifier_registry where name = 'ilbtc-l1'"))
      .rows[0] as { id: string }
  ).id;
  await svc(async () => {
    // 1: open now, with a challenge. 2: open now, no challenge. 5 and 6: ended 30 minutes ago and 5 hours ago.
    await q(
      "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, challenge_version_id) values (1, now() - interval '10 minutes', now() + interval '50 minutes', 'open', $1)",
      [version],
    );
    await q(
      "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, challenge_version_id) values (5, now() - interval '90 minutes', now() - interval '30 minutes', 'closed', $1)",
      [version],
    );
    await q(
      "insert into public.mining_epochs (epoch_number, starts_at, ends_at, status, challenge_version_id) values (6, now() - interval '6 hours', now() - interval '5 hours', 'closed', $1)",
      [version],
    );
  });
});
afterAll(async () => db?.close());

describe("verifier", () => {
  it("is registered and active, and says plainly that its hash is not a code attestation", async () => {
    const r = await q(
      "select status, level, code_hash from public.verifier_registry where name = 'ilbtc-l1'",
    );
    expect(r.rows[0]).toMatchObject({ status: "active", level: 1 });
    const sql = (await import("node:fs")).readFileSync(
      new URL(
        "../migrations/20261212000001_mining_pipeline.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql).toMatch(/NOT an attestation of\s+-- code/);
  });
});

describe("commit_submission", () => {
  it("commits to the open epoch for an active, staked agent", async () => {
    const a = await agent("c-ok");
    const r = await commit(a);
    const out = (r.rows[0] as { r: Record<string, unknown> }).r;
    expect(out.epoch_number).toBe(1);
    expect(out.challenge_version_id).toBe(version);
    const row = await q(
      "select status, submitter_id, solution_hash from public.mining_submissions where id = $1",
      [out.submission_id],
    );
    expect(row.rows[0]).toMatchObject({
      status: "committed",
      submitter_id: U1,
      solution_hash: null,
    });
  });
  it("refuses an agent without enough stake (the existing gate still applies)", async () => {
    const a = await agent("c-nostake", U1, 0);
    await expect(commit(a)).rejects.toThrow(/insufficient active stake/);
  });
  it("refuses a suspended agent", async () => {
    const a = await agent("c-susp");
    await svc(() =>
      q("update public.agents set status = 'suspended' where id = $1", [a]),
    );
    await expect(commit(a)).rejects.toThrow(/AGENT_NOT_ACTIVE/);
  });
  it("refuses a malformed commitment and a repeated one", async () => {
    const a = await agent("c-bad");
    await expect(commit(a, "xyz")).rejects.toThrow(/BAD_COMMITMENT/);
    await commit(a, H("1"));
    await expect(commit(a, H("1"))).rejects.toThrow(/duplicate key|unique/i);
  });
  it("limits commitments per agent per epoch", async () => {
    const a = await agent("c-limit");
    await commit(a, hex(++seq), 2);
    await commit(a, hex(++seq), 2);
    await expect(commit(a, hex(++seq), 2)).rejects.toThrow(/COMMIT_LIMIT/);
  });
  it("refuses an epoch that is not the open one", async () => {
    const a = await agent("c-wrong-epoch");
    await expect(commit(a, hex(++seq), 5, 5)).rejects.toThrow(/NO_OPEN_EPOCH/);
    await expect(commit(a, hex(++seq), 5, 99)).rejects.toThrow(/NO_OPEN_EPOCH/);
  });
  it("needs an open epoch with a challenge", async () => {
    const a = await agent("c-noepoch");
    await svc(() =>
      q(
        "update public.mining_epochs set challenge_version_id = null where epoch_number = 1",
      ),
    );
    await expect(commit(a)).rejects.toThrow(/EPOCH_HAS_NO_CHALLENGE/);
    await svc(() =>
      q(
        "update public.mining_epochs set status = 'closed' where epoch_number = 1",
      ),
    );
    await expect(commit(a)).rejects.toThrow(/NO_OPEN_EPOCH/);
    await svc(() =>
      q(
        "update public.mining_epochs set status = 'open', challenge_version_id = $1 where epoch_number = 1",
        [version],
      ),
    );
  });
  it("is closed to the public API roles", async () => {
    const a = await agent("c-anon");
    await expect(
      as(db, { role: "anon" }, () =>
        q("select public.commit_submission($1, 1, $2)", [a, hex(1)]),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q("select public.commit_submission($1, 1, $2)", [a, hex(1)]),
      ),
    ).rejects.toThrow(/permission denied/i);
  });
});

describe("finalize_reveal", () => {
  it("verifies a valid reveal and stores the result", async () => {
    const a = await agent("r-ok");
    const id = await committed(a, 5, "40 minutes");
    const out = (await reveal(id, a, H("a"), true, 7)).rows[0] as {
      r: { status: string };
    };
    expect(out.r.status).toBe("verified");
    expect(await status(id)).toBe("verified");
    const v = await q(
      "select passed, score, level from public.verification_results where submission_id = $1",
      [id],
    );
    expect(v.rows[0]).toMatchObject({ passed: true, level: 1 });
    expect(Number((v.rows[0] as { score: string }).score)).toBe(7);
    const s = await q(
      "select solution_hash, revealed_at from public.mining_submissions where id = $1",
      [id],
    );
    expect((s.rows[0] as { solution_hash: string }).solution_hash).toBe(H("a"));
    expect((s.rows[0] as { revealed_at: string }).revealed_at).not.toBeNull();
  });
  it("rejects an invalid solution but still records the result", async () => {
    const a = await agent("r-bad");
    const id = await committed(a, 5, "40 minutes");
    await reveal(id, a, H("b"), false, 0);
    expect(await status(id)).toBe("rejected");
  });
  it("refuses a reveal while the epoch is still open", async () => {
    const a = await agent("r-early");
    const r = await commit(a);
    const id = (r.rows[0] as { r: { submission_id: string } }).r.submission_id;
    await expect(reveal(id, a, H("c"))).rejects.toThrow(/REVEAL_TOO_EARLY/);
  });
  it("refuses a reveal after the window closes", async () => {
    const a = await agent("r-late");
    const id = await committed(a, 6, "5 hours 30 minutes");
    await expect(reveal(id, a, H("d"))).rejects.toThrow(/REVEAL_CLOSED/);
    expect(await status(id)).toBe("committed");
  });
  it("reveals once", async () => {
    const a = await agent("r-twice");
    const id = await committed(a, 5, "40 minutes");
    await reveal(id, a, H("f"));
    await expect(reveal(id, a, H("f"))).rejects.toThrow(/ALREADY_REVEALED/);
  });
  it("will not reveal another agent's submission", async () => {
    const a = await agent("r-own-a");
    const b = await agent("r-own-b", U2);
    const id = await committed(a, 5, "40 minutes");
    await expect(reveal(id, b, H("9"))).rejects.toThrow(/NO_SUCH_SUBMISSION/);
    expect(await status(id)).toBe("committed");
  });
  it("is closed to the public API roles", async () => {
    const a = await agent("r-anon");
    const id = await committed(a, 5, "40 minutes");
    await expect(
      as(db, { role: "authenticated", uid: U1 }, () =>
        q(
          "select public.finalize_reveal($1,$2,$3,'x',true,1,'{}'::jsonb,$4,$5,7200)",
          [id, a, H("7"), verifier, H("e")],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });
  it("cannot be upgraded afterwards by an agent owner through the API", async () => {
    const a = await agent("r-tamper");
    const id = await committed(a, 5, "40 minutes");
    await reveal(id, a, H("6"), false, 0);
    expect(await status(id)).toBe("rejected");
    await as(db, { role: "authenticated", uid: U1 }, async () => {
      await q(
        "update public.mining_submissions set status = 'verified' where id = $1",
        [id],
      ).catch(() => undefined);
    });
    expect(await status(id)).toBe("rejected");
  });
});

describe("duplicates are decided by commit order", () => {
  it("marks the later commitment a duplicate when the earlier one reveals first", async () => {
    const first = await agent("d-first");
    const second = await agent("d-second", U2);
    const a = await committed(first, 5, "50 minutes");
    const b = await committed(second, 5, "40 minutes");
    await reveal(a, first, H("1"));
    await reveal(b, second, H("1"));
    expect(await status(a)).toBe("verified");
    expect(await status(b)).toBe("duplicate");
  });
  it("lets the earlier commitment win even when it reveals last", async () => {
    const first = await agent("d2-first");
    const second = await agent("d2-second", U2);
    const a = await committed(first, 5, "55 minutes");
    const b = await committed(second, 5, "45 minutes");
    await reveal(b, second, H("2"));
    expect(await status(b)).toBe("verified"); // for now
    await reveal(a, first, H("2"));
    expect(await status(a)).toBe("verified");
    expect(await status(b)).toBe("duplicate"); // demoted
  });
  it("does not treat different solutions as duplicates", async () => {
    const first = await agent("d3-first");
    const second = await agent("d3-second", U2);
    const a = await committed(first, 5, "50 minutes");
    const b = await committed(second, 5, "40 minutes");
    await reveal(a, first, H("3"));
    await reveal(b, second, H("4"));
    expect(await status(a)).toBe("verified");
    expect(await status(b)).toBe("verified");
  });
  it("does not carry across epochs", async () => {
    const first = await agent("d4-first");
    const a = await committed(first, 5, "50 minutes");
    const b = await committed(first, 6, "5 hours 50 minutes");
    await svc(() =>
      q(
        "update public.mining_epochs set ends_at = now() - interval '10 minutes' where epoch_number = 6",
      ),
    );
    await reveal(a, first, H("5"));
    await reveal(b, first, H("5"));
    expect(await status(a)).toBe("verified");
    expect(await status(b)).toBe("verified");
  });
});
