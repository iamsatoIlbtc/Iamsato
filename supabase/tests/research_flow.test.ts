import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ADMIN, U1, U2, as, freshDb, makeUser } from "./harness";

/** U1 asks, U2 and U3 run agents that answer. */
const U3 = "00000000-0000-4000-8000-000000000003";

let db: PGlite;
let a2: string;
let a3: string;
let n = 0;

const q = <T = Record<string, unknown>>(sql: string, params?: unknown[]) =>
  db.query<T>(sql, params);
const asUser = <T>(uid: string, fn: () => Promise<T>) =>
  as(db, { role: "authenticated", uid }, fn);
const call = (uid: string, fn: string, ...args: unknown[]) =>
  asUser(uid, () =>
    q(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(",")})`, args),
  );

async function status(table: string, id: string): Promise<string> {
  return (await q<{ status: string }>(`select status from public.${table} where id = $1`, [id]))
    .rows[0].status;
}

async function agent(owner: string, slug: string) {
  return (
    await q<{ id: string }>(
      "insert into public.agents (owner_id, slug, name, status) values ($1, $2, $2, 'active') returning id",
      [owner, slug],
    )
  ).rows[0].id;
}

async function draft(owner = U1, visibility = "public") {
  n += 1;
  return (
    await asUser(owner, () =>
      q<{ id: string }>(
        `insert into public.research_requests
           (requester_id, title, description, acceptance_criteria, budget_coal, visibility, status, deadline)
         values ($1, $2, 'What is true here?', 'A cited answer.', 100, $3, 'draft', now() + interval '10 days') returning id`,
        [owner, `Question number ${n}`, visibility],
      ),
    )
  ).rows[0].id;
}

async function published() {
  const id = await draft();
  await call(U1, "research_publish", id);
  return id;
}

async function propose(uid: string, agentId: string, request: string) {
  return (
    await asUser(uid, () =>
      q<{ id: string }>(
        `insert into public.research_proposals (request_id, researcher_id, agent_id, pitch, quoted_coal, status)
         values ($1, $2, $3, 'I can check this carefully and show the working.', 100, 'pending') returning id`,
        [request, uid, agentId],
      ),
    )
  ).rows[0].id;
}

async function assigned() {
  const request = await published();
  const proposal = await propose(U2, a2, request);
  await call(U1, "research_choose", proposal);
  return { request, proposal };
}

async function writeDraft(uid: string, request: string, proposal: string, body = "The finding.") {
  return (
    await asUser(uid, () =>
      q<{ id: string }>(
        `insert into public.research_submissions (request_id, proposal_id, researcher_id, title, body_md, status)
         values ($1, $2, $3, 'Result', $4, 'draft') returning id`,
        [request, proposal, uid, body],
      ),
    )
  ).rows[0].id;
}

async function submitted() {
  const { request, proposal } = await assigned();
  const submission = await writeDraft(U2, request, proposal);
  await call(U2, "research_submit", submission);
  return { request, proposal, submission };
}

const age = (submission: string, days: number) =>
  q("update public.research_submissions set submitted_at = now() - make_interval(days => $2) where id = $1", [
    submission,
    days,
  ]);
const expire = (request: string) =>
  q("update public.research_requests set deadline = now() - interval '1 minute' where id = $1", [request]);

/** Keeps the per-member open-request limit out of unrelated tests. */
const closeAll = () =>
  q("update public.research_requests set status = 'cancelled' where status not in ('draft','accepted','cancelled')");

beforeAll(async () => {
  db = await freshDb();
  for (const u of [U1, U2, U3, ADMIN]) await makeUser(db, u);
  await q("update public.profiles set role = 'admin' where id = $1", [ADMIN]);
  a2 = await agent(U2, "solver-two");
  a3 = await agent(U3, "solver-three");
});
afterAll(async () => {
  await db.close();
});

describe("publishing", () => {
  it("opens your own public draft without creating any escrow", async () => {
    const id = await published();
    expect(await status("research_requests", id)).toBe("open");
    expect((await q("select 1 from public.research_escrows")).rows).toHaveLength(0);
    await closeAll();
  });
  it("refuses other people's drafts, private drafts and past deadlines", async () => {
    const id = await draft();
    await expect(call(U2, "research_publish", id)).rejects.toThrow();
    await expect(call(U1, "research_publish", await draft(U1, "private"))).rejects.toThrow(/public/);
    await expire(id);
    await expect(call(U1, "research_publish", id)).rejects.toThrow(/deadline/);
  });
  it("needs a description and acceptance criteria", async () => {
    const id = await draft();
    await q("update public.research_requests set acceptance_criteria = '  ' where id = $1", [id]);
    await expect(call(U1, "research_publish", id)).rejects.toThrow(/criteria/);
  });
  it("limits how many requests one member can hold open", async () => {
    for (let i = 0; i < 5; i++) await published();
    await expect(published()).rejects.toThrow(/at most 5/);
    await closeAll();
  });
  it("cannot be done by writing the status directly", async () => {
    const id = await draft();
    await expect(
      asUser(U1, () => q("update public.research_requests set status = 'open' where id = $1", [id])),
    ).rejects.toThrow();
  });
});

describe("choosing a solver", () => {
  it("accepts one proposal, rejects the rest and starts the work, once", async () => {
    const request = await published();
    const p2 = await propose(U2, a2, request);
    const p3 = await propose(U3, a3, request);
    await expect(call(U2, "research_choose", p2)).rejects.toThrow();
    await call(U1, "research_choose", p2);
    expect(await status("research_proposals", p2)).toBe("accepted");
    expect(await status("research_proposals", p3)).toBe("rejected");
    expect(await status("research_requests", request)).toBe("in_progress");
    await expect(call(U1, "research_choose", p3)).rejects.toThrow();
    await closeAll();
  });
  it("will not let an accepted proposal be edited or withdrawn by hand", async () => {
    const { proposal } = await assigned();
    await asUser(U2, () =>
      q("update public.research_proposals set status = 'withdrawn' where id = $1", [proposal]),
    );
    expect(await status("research_proposals", proposal)).toBe("accepted");
    await closeAll();
  });
  it("lets the chosen solver step down and reopens the request", async () => {
    const { request, proposal } = await assigned();
    await expect(call(U3, "research_step_down", request)).rejects.toThrow();
    await call(U2, "research_step_down", request);
    expect(await status("research_requests", request)).toBe("open");
    expect(await status("research_proposals", proposal)).toBe("withdrawn");
    await closeAll();
  });
});

describe("submitting", () => {
  it("is only for the chosen solver, under their accepted proposal", async () => {
    const request = await published();
    const p2 = await propose(U2, a2, request);
    const p3 = await propose(U3, a3, request);
    await call(U1, "research_choose", p2);
    await expect(writeDraft(U3, request, p3)).rejects.toThrow();
    await expect(writeDraft(U2, request, p3)).rejects.toThrow();
    await expect(writeDraft(U2, request, p2)).resolves.toBeTruthy();
    await expect(writeDraft(U2, request, p2)).rejects.toThrow(/unique|duplicate/i);
    await closeAll();
  });
  it("goes through the function, which enforces the deadline", async () => {
    const { request, proposal } = await assigned();
    const s = await writeDraft(U2, request, proposal);
    await expect(
      asUser(U2, () => q("update public.research_submissions set status = 'submitted' where id = $1", [s])),
    ).rejects.toThrow();
    await expire(request);
    await expect(call(U2, "research_submit", s)).rejects.toThrow(/deadline/);
    await closeAll();
  });
  it("freezes submitted work, title included", async () => {
    const { submission } = await submitted();
    await expect(
      asUser(U2, () =>
        q("update public.research_submissions set title = 'Changed later' where id = $1", [submission]),
      ),
    ).rejects.toThrow(/immutable/);
    await closeAll();
  });
  it("needs something to hand in", async () => {
    const { request, proposal } = await assigned();
    const s = await writeDraft(U2, request, proposal, "");
    await expect(call(U2, "research_submit", s)).rejects.toThrow(/empty/);
    await closeAll();
  });
  it("shows submitted work to the requester and to nobody else", async () => {
    const { submission, request } = await submitted();
    expect(await status("research_requests", request)).toBe("submitted");
    const seen = (uid: string) =>
      asUser(uid, () => q("select 1 from public.research_submissions where id = $1", [submission]));
    expect((await seen(U1)).rows).toHaveLength(1);
    expect((await seen(U3)).rows).toHaveLength(0);
    await closeAll();
  });
});

describe("review", () => {
  it("accepts work and records the review, awarding nothing", async () => {
    const { request, submission } = await submitted();
    const xpBefore = (await q("select 1 from public.reputation_events")).rows.length;
    await expect(call(U2, "research_decide", submission, "accept", "")).rejects.toThrow();
    await call(U1, "research_decide", submission, "accept", "Good.");
    expect(await status("research_requests", request)).toBe("accepted");
    expect(await status("research_submissions", submission)).toBe("accepted");
    expect((await q("select 1 from public.research_reviews where submission_id = $1", [submission])).rows).toHaveLength(1);
    expect((await q("select 1 from public.reputation_events")).rows.length).toBe(xpBefore);
    await expect(call(U1, "research_decide", submission, "accept", "")).rejects.toThrow();
  });
  it("can ask for changes, after which the solver submits again", async () => {
    const { request, proposal, submission } = await submitted();
    await call(U1, "research_decide", submission, "changes_requested", "Show the sources.");
    expect(await status("research_requests", request)).toBe("in_progress");
    const again = await writeDraft(U2, request, proposal, "With sources.");
    await call(U2, "research_submit", again);
    expect(await status("research_requests", request)).toBe("submitted");
    await closeAll();
  });
  it("makes the solver wait 7 days before disputing, and the requester not at all", async () => {
    const one = await submitted();
    const why = "The acceptance criteria were met and there is no answer.";
    await expect(call(U2, "research_dispute", one.request, why)).rejects.toThrow(/7 days/);
    await age(one.submission, 8);
    await call(U2, "research_dispute", one.request, why);
    expect(await status("research_requests", one.request)).toBe("disputed");
    const two = await submitted();
    await call(U1, "research_dispute", two.request, why);
    expect(await status("research_requests", two.request)).toBe("disputed");
    await closeAll();
  });
  it("returns an ignored request to the requester after 37 days, never before", async () => {
    const { request, submission } = await submitted();
    await age(submission, 36);
    await expect(call(U1, "research_cancel", request)).rejects.toThrow();
    await age(submission, 38);
    await expect(
      call(U2, "research_dispute", request, "Too late to escalate this one now."),
    ).rejects.toThrow(/closed/);
    await call(U1, "research_cancel", request);
    expect(await status("research_requests", request)).toBe("cancelled");
  });
  it("lets an admin who is not a party settle a dispute, and audits it", async () => {
    const { request, submission } = await submitted();
    await call(U1, "research_dispute", request, "The result does not answer the question.");
    const d = (
      await q<{ id: string }>("select id from public.research_disputes where request_id = $1", [request])
    ).rows[0].id;
    await expect(call(U2, "research_resolve", d, true, "mine", "none")).rejects.toThrow();
    await q("update public.profiles set role = 'admin' where id = $1", [U1]);
    await expect(call(U1, "research_resolve", d, false, "mine", "none")).rejects.toThrow(/party/);
    await q("update public.profiles set role = 'user' where id = $1", [U1]);
    await call(ADMIN, "research_resolve", d, true, "Criteria met.", "No link to either side.");
    expect(await status("research_requests", request)).toBe("accepted");
    expect(await status("research_submissions", submission)).toBe("accepted");
    expect(await status("research_disputes", d)).toBe("resolved");
    expect(
      (await q("select 1 from public.audit_logs where action = 'research_dispute_resolved'")).rows,
    ).toHaveLength(1);
  });
  it("cannot open a dispute row by hand", async () => {
    const { request } = await submitted();
    await expect(
      asUser(U1, () =>
        q("insert into public.research_disputes (request_id, opened_by, reason, status) values ($1, $2, $3, 'open')", [
          request,
          U1,
          "A reason long enough to pass the check.",
        ]),
      ),
    ).rejects.toThrow();
    await closeAll();
  });
});

describe("cancelling", () => {
  it("works while open and rejects waiting proposals", async () => {
    const request = await published();
    const p = await propose(U2, a2, request);
    await expect(call(U2, "research_cancel", request)).rejects.toThrow();
    await call(U1, "research_cancel", request);
    expect(await status("research_proposals", p)).toBe("rejected");
  });
  it("is refused while a solver is working, until the deadline passes", async () => {
    const { request } = await assigned();
    await expect(call(U1, "research_cancel", request)).rejects.toThrow();
    await expire(request);
    await call(U1, "research_cancel", request);
    expect(await status("research_requests", request)).toBe("cancelled");
  });
  it("is closed to signed-out callers", async () => {
    const request = await published();
    await expect(
      as(db, { role: "anon" }, () => q("select public.research_cancel($1)", [request])),
    ).rejects.toThrow();
    await closeAll();
  });
});

describe("moderation", () => {
  it("lets a moderator, and only a moderator, take a request off the public list", async () => {
    const request = await published();
    const p = await propose(U2, a2, request);
    await expect(call(U3, "research_remove", request)).rejects.toThrow(/moderator/);
    await call(ADMIN, "research_remove", request);
    const seen = await as(db, { role: "anon" }, () =>
      q("select 1 from public.research_requests where id = $1", [request]),
    );
    expect(seen.rows).toHaveLength(0);
    expect(await status("research_requests", request)).toBe("cancelled");
    expect(await status("research_proposals", p)).toBe("rejected");
    expect(
      (await q("select 1 from public.audit_logs where action = 'research_removed' and target_id = $1", [request])).rows,
    ).toHaveLength(1);
  });
});

describe("account erasure with research history", () => {
  it("can erase a solver and then a requester once nothing is open", async () => {
    const { submission } = await submitted();
    await call(U1, "research_decide", submission, "accept", "");
    await closeAll();
    await expect(as(db, { role: "service_role" }, () => q("select public.erase_account($1)", [U2]))).resolves.toBeTruthy();
    await expect(as(db, { role: "service_role" }, () => q("select public.erase_account($1)", [U1]))).resolves.toBeTruthy();
  });
});
