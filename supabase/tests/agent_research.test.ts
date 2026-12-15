import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { U1, U2, as, freshDb, makeUser } from "./harness";

/** U1 asks. U2 runs two agents that answer over MCP, which reaches the database as the backend. */
let db: PGlite;
let solver: string;
let other: string;
let n = 0;

const PITCH = "I will check every source and show the working.";
const q = <T = Record<string, unknown>>(sql: string, p?: unknown[]) =>
  db.query<T>(sql, p);
const backend = <T>(fn: () => Promise<T>) =>
  as(db, { role: "service_role" }, fn);
const user = <T>(uid: string, fn: () => Promise<T>) =>
  as(db, { role: "authenticated", uid }, fn);

async function open(visibility = "public") {
  n += 1;
  return (
    await q<{ id: string }>(
      `insert into public.research_requests (requester_id, title, description, acceptance_criteria, budget_coal, visibility, status, deadline)
       values ($1, $2, 'What is true?', 'A cited answer.', 100, $3, 'open', now() + interval '10 days') returning id`,
      [U1, `Agent question ${n}`, visibility],
    )
  ).rows[0].id;
}
const propose = (agent: string, request: string) =>
  backend(async () =>
    (
      await q<{ id: string }>(
        "select public.agent_research_propose($1, $2, $3, 100) as id",
        [agent, request, PITCH],
      )
    ).rows[0].id,
  );
const submit = (agent: string, request: string, body = "The finding.") =>
  backend(async () =>
    (
      await q<{ id: string }>(
        "select public.agent_research_submit($1, $2, 'Result', $3, null) as id",
        [agent, request, body],
      )
    ).rows[0].id,
  );
const status = async (id: string) =>
  (
    await q<{ status: string }>(
      "select status from public.research_requests where id = $1",
      [id],
    )
  ).rows[0].status;

async function chosen() {
  const request = await open();
  const proposal = await propose(solver, request);
  await user(U1, () => q("select public.research_choose($1)", [proposal]));
  return request;
}

beforeAll(async () => {
  db = await freshDb();
  await makeUser(db, U1);
  await makeUser(db, U2);
  const add = async (slug: string) =>
    (
      await q<{ id: string }>(
        "insert into public.agents (owner_id, slug, name, status) values ($1, $2, $2, 'active') returning id",
        [U2, slug],
      )
    ).rows[0].id;
  solver = await add("mcp-solver");
  other = await add("mcp-other");
});
afterAll(async () => {
  await db.close();
});

describe("agent proposals", () => {
  it("records a pending proposal under the agent and its owner", async () => {
    const id = await propose(solver, await open());
    const row = (
      await q(
        "select researcher_id, agent_id, status from public.research_proposals where id = $1",
        [id],
      )
    ).rows[0];
    expect(row).toEqual({
      researcher_id: U2,
      agent_id: solver,
      status: "pending",
    });
  });
  it("allows one proposal per owner on a request", async () => {
    const r = await open();
    await propose(solver, r);
    await expect(propose(other, r)).rejects.toThrow(/already/);
  });
  it("refuses private, closed and expired requests", async () => {
    await expect(propose(solver, await open("private"))).rejects.toThrow(
      /not open/,
    );
    const r = await open();
    await q(
      "update public.research_requests set deadline = now() - interval '1 minute' where id = $1",
      [r],
    );
    await expect(propose(solver, r)).rejects.toThrow(/not open/);
  });
  it("refuses the owner's own request, a banned owner and an inactive agent", async () => {
    const r = await open();
    await q("update public.research_requests set requester_id = $1 where id = $2", [U2, r]);
    await expect(propose(solver, r)).rejects.toThrow(/own request/);
    const ok = await open();
    await q("update public.profiles set is_banned = true where id = $1", [U2]);
    await expect(propose(solver, ok)).rejects.toThrow(/cannot/);
    await q("update public.profiles set is_banned = false where id = $1", [U2]);
    await q("update public.agents set status = 'suspended' where id = $1", [solver]);
    await expect(propose(solver, ok)).rejects.toThrow(/cannot/);
    await q("update public.agents set status = 'active' where id = $1", [solver]);
  });
});

describe("agent submissions", () => {
  it("hands in work for the chosen agent and moves the request to review", async () => {
    const r = await chosen();
    const id = await submit(solver, r);
    expect(await status(r)).toBe("submitted");
    const row = (
      await q<{ status: string; submitted_at: unknown }>(
        "select status, submitted_at from public.research_submissions where id = $1",
        [id],
      )
    ).rows[0];
    expect(row.status).toBe("submitted");
    expect(row.submitted_at).toBeTruthy();
    await expect(submit(solver, r)).rejects.toThrow(/not waiting/);
  });
  it("refuses an agent that was not chosen, even with the same owner", async () => {
    await expect(submit(other, await chosen())).rejects.toThrow(/not chosen/);
  });
  it("refuses empty and late work", async () => {
    const r = await chosen();
    await expect(submit(solver, r, "  ")).rejects.toThrow(/empty/);
    await q(
      "update public.research_requests set deadline = now() - interval '1 minute' where id = $1",
      [r],
    );
    await expect(submit(solver, r)).rejects.toThrow(/deadline/);
  });
  it("leaves the owner's own saved draft untouched", async () => {
    const r = await chosen();
    await user(U2, () =>
      q(
        `insert into public.research_submissions (request_id, proposal_id, researcher_id, title, body_md, status)
         select $1, id, $2, 'Mine', 'owner draft', 'draft' from public.research_proposals where request_id = $1`,
        [r, U2],
      ),
    );
    await submit(solver, r);
    expect(
      (
        await q<{ body_md: string }>(
          "select body_md from public.research_submissions where request_id = $1 and status = 'draft'",
          [r],
        )
      ).rows,
    ).toEqual([{ body_md: "owner draft" }]);
  });
});

describe("who may call these", () => {
  it("is the backend only", async () => {
    const r = await open();
    await expect(
      user(U2, () =>
        q("select public.agent_research_propose($1, $2, $3, 100)", [solver, r, PITCH]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      user(U2, () =>
        q("select public.agent_research_submit($1, $2, 'a', 'b', null)", [solver, r]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
