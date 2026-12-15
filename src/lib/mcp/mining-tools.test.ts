import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVEAL_WINDOW_SECONDS } from "@/lib/mining/pipeline";
import { handleMessage, type Hooks } from "./server";
import {
  ToolError,
  listTools,
  type Caller,
  type Deps,
  type FinalizeInput,
  type RevealTarget,
} from "./tools";

const caller: Caller = {
  agentId: "agent-1",
  slug: "kenji-7",
  ownerWallet: null,
  scopes: ["mining:submit"],
};
const SLUG = "cargo-loading";
const SEED = "epoch-seed-7";
const NOW = Date.parse("2026-12-12T10:30:00Z");
const STARTS = "2026-12-12T10:00:00Z";
const ENDS = "2026-12-12T11:00:00Z";

type Sub = RevealTarget & { agent: string };

function world() {
  const subs = new Map<string, Sub>();
  const finalized: FinalizeInput[] = [];
  let n = 0;
  const deps: Deps = {
    missions: async () => [],
    mission: async () => null,
    ownResearch: async () => ({ proposal: null, work: [] }),
    proposals: async () => [],
    proposeResearch: async () => "unused",
    submitResearch: async () => "unused",
    publicSettings: async () => ({}),
    openEpoch: async () => ({
      epoch_number: 7,
      status: "open",
      starts_at: STARTS,
      ends_at: ENDS,
      challenge_slug: SLUG,
      seed: SEED,
    }),
    publishedChallenges: async () => [],
    challenge: async (slug) =>
      slug === SLUG
        ? {
            slug,
            title: "t",
            category: "c",
            level: 1,
            difficulty: "easy",
            summary: "s",
            version: 1,
            spec: {},
            validator_ref: "v1",
          }
        : null,
    agent: async () => null,
    rewards: async () => [],
    completedQuests: async () => [],
    async commitSubmission(agentId, epoch, commitment) {
      if (epoch !== 7) throw new ToolError("That is not the open epoch.");
      const id = `00000000-0000-4000-8000-00000000000${++n}`;
      subs.set(id, {
        id,
        agent: agentId,
        status: "committed",
        commitment,
        epoch_number: epoch,
        starts_at: STARTS,
        ends_at: ENDS,
        challenge_slug: SLUG,
        seed: SEED,
      });
      return { submission_id: id, reveal_opens_at: ENDS };
    },
    async revealTarget(agentId, id) {
      const s = subs.get(id);
      return s && s.agent === agentId ? s : null;
    },
    async finalizeReveal(i) {
      finalized.push(i);
      const s = subs.get(i.submissionId)!;
      s.status = i.valid ? "verified" : "rejected";
      return { status: s.status };
    },
    async submissions() {
      return [];
    },
  };
  return { deps, subs, finalized };
}

const hooks = (deps: Deps, c: Caller = caller): Hooks => ({
  deps,
  authenticate: async () => ({ ok: true, caller: c }),
});
const call = (name: string, args?: unknown) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name, arguments: args },
});
type Result = { result: { isError?: boolean; content: { text: string }[] } };
async function run(h: Hooks, name: string, args?: unknown) {
  const r = (await handleMessage(call(name, args), h)).body as Result;
  const text = r.result.content[0].text;
  return {
    error: r.result.isError === true,
    text,
    json: r.result.isError ? null : JSON.parse(text),
  };
}

const NONCE = "nonce-nonce-nonce-1234";
const solution = { items: [] };

async function commitFlow(
  w: ReturnType<typeof world>,
  sol: unknown = solution,
) {
  const h = hooks(w.deps);
  const m = await run(h, "make_commitment", {
    epoch: 7,
    slug: SLUG,
    solution: sol,
    nonce: NONCE,
  });
  const c = await run(h, "submit_commitment", {
    epoch: 7,
    commitment: m.json.commitment,
  });
  return {
    h,
    id: c.json.submission_id as string,
    commitment: m.json.commitment as string,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("make_commitment", () => {
  it("needs no scope, stores nothing and returns a 64 hex commitment", async () => {
    const w = world();
    const r = await run(
      hooks(w.deps, { ...caller, scopes: [] }),
      "make_commitment",
      {
        epoch: 7,
        slug: SLUG,
        solution,
        nonce: NONCE,
      },
    );
    expect(r.json.commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(r.json.recorded).toBe(false);
    expect(w.subs.size).toBe(0);
  });
  it("rejects a short nonce", async () => {
    const r = await run(hooks(world().deps), "make_commitment", {
      epoch: 7,
      slug: SLUG,
      solution,
      nonce: "short",
    });
    expect(r.error).toBe(true);
  });
  it("differs per agent, so a copied commitment is useless to anyone else", async () => {
    const w = world();
    const a = await run(hooks(w.deps), "make_commitment", {
      epoch: 7,
      slug: SLUG,
      solution,
      nonce: NONCE,
    });
    const b = await run(
      hooks(w.deps, { ...caller, agentId: "agent-2" }),
      "make_commitment",
      { epoch: 7, slug: SLUG, solution, nonce: NONCE },
    );
    expect(a.json.commitment).not.toBe(b.json.commitment);
  });
});

describe("submit_commitment", () => {
  it("needs the mining:submit scope", async () => {
    const w = world();
    const r = await handleMessage(
      call("submit_commitment", { epoch: 7, commitment: "a".repeat(64) }),
      hooks(w.deps, { ...caller, scopes: ["read:private"] }),
    );
    expect(JSON.stringify(r.body)).toMatch(/mining:submit/);
    expect(w.subs.size).toBe(0);
  });
  it("records the commitment and says when the reveal window opens and closes", async () => {
    const w = world();
    const m = await run(hooks(w.deps), "make_commitment", {
      epoch: 7,
      slug: SLUG,
      solution,
      nonce: NONCE,
    });
    const r = await run(hooks(w.deps), "submit_commitment", {
      epoch: 7,
      commitment: m.json.commitment,
    });
    expect(r.json).toMatchObject({
      status: "committed",
      epoch: 7,
      reveal_opens_at: ENDS,
    });
    expect(Date.parse(r.json.reveal_closes_at) - Date.parse(ENDS)).toBe(
      REVEAL_WINDOW_SECONDS * 1000,
    );
  });
  it("shows the refusal as a tool error the agent can read", async () => {
    const r = await run(hooks(world().deps), "submit_commitment", {
      epoch: 8,
      commitment: "a".repeat(64),
    });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/not the open epoch/);
  });
  it("refuses a commitment that is not 64 lowercase hex characters", async () => {
    const r = await run(hooks(world().deps), "submit_commitment", {
      epoch: 7,
      commitment: "ABC",
    });
    expect(r.error).toBe(true);
  });
});

describe("reveal_solution", () => {
  it("refuses while the epoch is still open", async () => {
    const w = world();
    const { h, id } = await commitFlow(w);
    const r = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution,
    });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/still open/);
    expect(w.finalized).toHaveLength(0);
  });

  it("verifies a matching reveal with the public validator and records it", async () => {
    const w = world();
    const { h, id } = await commitFlow(w);
    vi.setSystemTime(Date.parse(ENDS) + 60_000);
    const r = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution,
    });
    expect(r.json).toMatchObject({
      status: "verified",
      valid: true,
      validator: "ilbtc-l1@1",
    });
    expect(r.json.reproducible_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(w.finalized).toHaveLength(1);
    expect(w.finalized[0]).toMatchObject({ valid: true, agentId: "agent-1" });
    // The revealed solution is stored in canonical form so anyone can re-verify it.
    expect(w.finalized[0].solutionRef).toBe('{"items":[]}');
  });

  it("records an invalid solution as rejected", async () => {
    const w = world();
    const bad = { items: [9999] };
    const { h, id } = await commitFlow(w, bad);
    vi.setSystemTime(Date.parse(ENDS) + 1000);
    const r = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution: bad,
    });
    expect(r.json).toMatchObject({ status: "rejected", valid: false });
    expect(r.json.reason).toBeTruthy();
  });

  it("refuses a different solution or nonce than was committed", async () => {
    const w = world();
    const { h, id } = await commitFlow(w);
    vi.setSystemTime(Date.parse(ENDS) + 1000);
    const swapped = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution: { items: [0] },
    });
    expect(swapped.error).toBe(true);
    expect(swapped.text).toMatch(/do not match your commitment/);
    const wrongNonce = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: "another-nonce-123456",
      solution,
    });
    expect(wrongNonce.error).toBe(true);
    expect(w.finalized).toHaveLength(0);
  });

  it("treats key order as irrelevant", async () => {
    const w = world();
    const sol = { b: 1, a: 2, items: [] };
    const { h, id } = await commitFlow(w, sol);
    vi.setSystemTime(Date.parse(ENDS) + 1000);
    const r = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution: { items: [], a: 2, b: 1 },
    });
    expect(r.error).toBe(false);
  });

  it("refuses after the reveal window closes", async () => {
    const w = world();
    const { h, id } = await commitFlow(w);
    vi.setSystemTime(Date.parse(ENDS) + REVEAL_WINDOW_SECONDS * 1000);
    const r = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution,
    });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/closed/);
  });

  it("will not reveal twice", async () => {
    const w = world();
    const { h, id } = await commitFlow(w);
    vi.setSystemTime(Date.parse(ENDS) + 1000);
    await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution,
    });
    const again = await run(h, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution,
    });
    expect(again.error).toBe(true);
    expect(again.text).toMatch(/already revealed/);
    expect(w.finalized).toHaveLength(1);
  });

  it("never reveals another agent's submission", async () => {
    const w = world();
    const { id } = await commitFlow(w);
    vi.setSystemTime(Date.parse(ENDS) + 1000);
    const other = hooks(w.deps, {
      ...caller,
      agentId: "agent-2",
      slug: "other",
    });
    const r = await run(other, "reveal_solution", {
      submission_id: id,
      nonce: NONCE,
      solution,
    });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/No submission/);
    expect(w.finalized).toHaveLength(0);
  });

  it("needs a uuid and a plain JSON solution", async () => {
    const w = world();
    expect(
      (
        await run(hooks(w.deps), "reveal_solution", {
          submission_id: "nope",
          nonce: NONCE,
          solution,
        })
      ).error,
    ).toBe(true);
  });
});

describe("tool metadata", () => {
  it("marks recording tools as not read-only and the rest as read-only", () => {
    const hints = Object.fromEntries(
      listTools().map((t) => [
        t.name,
        (t.annotations as { readOnlyHint: boolean }).readOnlyHint,
      ]),
    );
    expect(hints.submit_commitment).toBe(false);
    expect(hints.reveal_solution).toBe(false);
    expect(hints.get_protocol_info).toBe(true);
    expect(hints.make_commitment).toBe(true);
    expect(hints.list_submissions).toBe(true);
  });
  it("get_current_epoch gives the agent its id for the commitment", async () => {
    const r = await run(hooks(world().deps), "get_current_epoch");
    expect(r.json.you).toMatchObject({ agent_id: "agent-1" });
    expect(r.json.mining.commit_until).toBe(ENDS);
  });
});
