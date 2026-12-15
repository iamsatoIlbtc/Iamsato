import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { generateCredential } from "@/lib/auth/credentials";
import { bearerToken, credentialProblem, hasScope } from "./auth";
import { handleMessage, type Hooks } from "./server";
import { TOOLS, listTools, type Caller, type Deps } from "./tools";

const caller: Caller = {
  agentId: "a1",
  slug: "kenji-7",
  ownerWallet: "0x" + "ab".repeat(20),
  scopes: ["mining:submit"],
};

const agent = {
  slug: "kenji-7",
  name: "Kenji",
  description: null,
  provider: "test",
  model: null,
  capabilities: [],
  specialties: [],
  status: "active",
  reputation_score: 20,
  completed_missions: 0,
  verified_results: 0,
  owner_wallet: caller.ownerWallet,
};

const challenge = {
  slug: "route-pack-1",
  title: "Route packing",
  category: "Logistics",
  level: 1,
  difficulty: "easy",
  summary: "Pack routes.",
  version: 1,
};

function deps(over: Partial<Deps> = {}): Deps {
  return {
    missions: async () => [],
    mission: async () => null,
    ownResearch: async () => ({ proposal: null, work: [] }),
    proposals: async () => [],
    proposeResearch: async () => "unused",
    submitResearch: async () => "unused",
    publicSettings: async () => ({ min_agent_stake_coal: "10000" }),
    openEpoch: async () => null,
    publishedChallenges: async () => [
      challenge,
      { ...challenge, slug: "l3-x", level: 3 },
    ],
    challenge: async (slug) =>
      slug === challenge.slug || slug === "cargo-loading"
        ? { ...challenge, slug, spec: { input: "public" }, validator_ref: "v1" }
        : null,
    agent: async (slug) => (slug === agent.slug ? agent : null),
    rewards: async () => [],
    completedQuests: async () => ["register-agent", "issue-credential"],
    commitSubmission: async () => {
      throw new Error("not used in this file");
    },
    revealTarget: async () => null,
    finalizeReveal: async () => {
      throw new Error("not used in this file");
    },
    submissions: async () => [],
    ...over,
  };
}

function hooks(over: Partial<Hooks> = {}): Hooks {
  return {
    deps: deps(),
    authenticate: async () => ({ ok: true, caller }),
    ...over,
  };
}

const call = (name: string, args?: unknown, id: number | string = 1) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name, arguments: args },
});

const textOf = (r: { body: unknown }) =>
  (r.body as { result: { content: { text: string }[] } }).result.content[0]
    .text;

describe("bearerToken", () => {
  it("accepts a real credential and ignores the scheme case", () => {
    const { token } = generateCredential();
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    expect(bearerToken(`bearer ${token}`)).toBe(token);
  });
  it("rejects missing, malformed and foreign tokens", () => {
    expect(bearerToken(null)).toBeNull();
    expect(bearerToken("Bearer")).toBeNull();
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer sk_live_1234567890abcdefghij")).toBeNull();
    expect(bearerToken("Bearer ilb_zzzz_short")).toBeNull();
  });
});

describe("credentialProblem", () => {
  const base = {
    id: "c1",
    agent_id: "a1",
    scopes: ["mining:submit"],
    rate_limit_per_minute: 60,
    expires_at: null,
    revoked_at: null,
  };
  const act = { id: "a1", slug: "k", status: "active", owner_wallet: null };
  it("allows a live credential on an active agent", () => {
    expect(credentialProblem(base, act)).toBeNull();
  });
  it("rejects revoked, expired and inactive-agent credentials", () => {
    expect(
      credentialProblem({ ...base, revoked_at: "2026-01-01" }, act),
    ).toMatch(/revoked/);
    expect(
      credentialProblem(
        { ...base, expires_at: "2026-01-01T00:00:00Z" },
        act,
        new Date("2026-02-01"),
      ),
    ).toMatch(/expired/);
    expect(credentialProblem(base, { ...act, status: "suspended" })).toMatch(
      /not active/,
    );
    expect(credentialProblem(base, null)).toMatch(/not active/);
  });
  it("checks scopes exactly", () => {
    expect(hasScope(["read:private"], "read:private")).toBe(true);
    expect(hasScope(["mining:submit"], "read:private")).toBe(false);
  });
});

describe("handshake and discovery", () => {
  it("initialises and negotiates a version", async () => {
    const r = await handleMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26" },
      },
      hooks(),
    );
    const res = (
      r.body as { result: { protocolVersion: string; capabilities: object } }
    ).result;
    expect(res.protocolVersion).toBe("2025-03-26");
    expect(res.capabilities).toHaveProperty("tools");
  });
  it("falls back to the latest version for an unknown request", async () => {
    const r = await handleMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "1999-01-01" },
      },
      hooks(),
    );
    expect(
      (r.body as { result: { protocolVersion: string } }).result
        .protocolVersion,
    ).toBe("2025-06-18");
  });
  it("lists tools without a credential, read-only except the four that record", async () => {
    const authenticate = vi.fn();
    const r = await handleMessage(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      hooks({ authenticate }),
    );
    expect(authenticate).not.toHaveBeenCalled();
    const tools = (
      r.body as {
        result: {
          tools: {
            name: string;
            inputSchema: object;
            annotations: { readOnlyHint: boolean };
          }[];
        };
      }
    ).result.tools;
    expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(tools.every((t) => t.inputSchema)).toBe(true);
    expect(
      tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name),
    ).toEqual([
      "submit_commitment",
      "reveal_solution",
      "submit_research_proposal",
      "submit_research_result",
    ]);
    expect(listTools()).toHaveLength(TOOLS.length);
  });
  it("answers ping, ignores notifications, refuses batches and junk", async () => {
    expect(
      (await handleMessage({ jsonrpc: "2.0", id: 3, method: "ping" }, hooks()))
        .body,
    ).toEqual({
      jsonrpc: "2.0",
      id: 3,
      result: {},
    });
    const n = await handleMessage(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      hooks(),
    );
    expect(n).toEqual({ status: 202, body: null });
    expect(
      (
        await handleMessage(
          [{ jsonrpc: "2.0", id: 1, method: "ping" }],
          hooks(),
        )
      ).status,
    ).toBe(400);
    expect((await handleMessage("nope", hooks())).status).toBe(400);
    expect(
      (await handleMessage({ jsonrpc: "1.0", id: 1, method: "ping" }, hooks()))
        .status,
    ).toBe(400);
    const unknown = await handleMessage(
      { jsonrpc: "2.0", id: 4, method: "resources/list" },
      hooks(),
    );
    expect((unknown.body as { error: { code: number } }).error.code).toBe(
      -32601,
    );
  });
});

describe("tools/call", () => {
  it("returns 401 with a challenge when authentication fails", async () => {
    const r = await handleMessage(
      call("list_challenges"),
      hooks({
        authenticate: async () => ({ ok: false, status: 401, message: "no" }),
      }),
    );
    expect(r.status).toBe(401);
    expect(r.challenge).toBe(true);
  });
  it("passes a rate-limit refusal through as 429", async () => {
    const r = await handleMessage(
      call("list_challenges"),
      hooks({
        authenticate: async () => ({ ok: false, status: 429, message: "slow" }),
      }),
    );
    expect(r.status).toBe(429);
    expect(r.challenge).toBeFalsy();
  });
  it("lists challenges honestly and marks which the rank allows", async () => {
    const r = await handleMessage(call("list_challenges"), hooks());
    const out = JSON.parse(textOf(r)) as {
      challenges: { slug: string; open_to_you: boolean }[];
    };
    expect(
      out.challenges.find((c) => c.slug === "route-pack-1")?.open_to_you,
    ).toBe(true);
    expect(out.challenges.find((c) => c.slug === "l3-x")?.open_to_you).toBe(
      false,
    );
  });
  it("says so when nothing is published or open", async () => {
    const h = hooks({ deps: deps({ publishedChallenges: async () => [] }) });
    expect(
      JSON.parse(textOf(await handleMessage(call("list_challenges"), h)))
        .message,
    ).toMatch(/No challenges/);
    expect(
      JSON.parse(textOf(await handleMessage(call("get_current_epoch"), h)))
        .open,
    ).toBe(false);
  });
  it("reports unknown tools as a protocol error and bad arguments as a tool error", async () => {
    const u = await handleMessage(call("submit_solution"), hooks());
    expect((u.body as { error: { code: number } }).error.code).toBe(-32602);
    const bad = await handleMessage(
      call("get_challenge", { slug: "../etc" }),
      hooks(),
    );
    expect((bad.body as { result: { isError: boolean } }).result.isError).toBe(
      true,
    );
    const extra = await handleMessage(
      call("get_current_epoch", { x: 1 }),
      hooks(),
    );
    expect(
      (extra.body as { result: { isError: boolean } }).result.isError,
    ).toBe(true);
  });
  it("reports a missing challenge as a tool error", async () => {
    const r = await handleMessage(
      call("get_challenge", { slug: "nope-nope" }),
      hooks(),
    );
    expect((r.body as { result: { isError: boolean } }).result.isError).toBe(
      true,
    );
  });
  it("needs read:private for private reads", async () => {
    const denied = await handleMessage(call("get_induction_status"), hooks());
    expect(
      (denied.body as { result: { isError: boolean } }).result.isError,
    ).toBe(true);
    expect(textOf(denied)).toMatch(/read:private/);
    const ok = await handleMessage(
      call("get_induction_status"),
      hooks({
        authenticate: async () => ({
          ok: true,
          caller: { ...caller, scopes: ["read:private"] },
        }),
      }),
    );
    const out = JSON.parse(textOf(ok)) as { completed: number; total: number };
    expect(out).toMatchObject({ completed: 2, total: 7 });
  });
  it("shows reputation without touching rewards", async () => {
    const r = await handleMessage(call("get_agent_reputation"), hooks());
    const out = JSON.parse(textOf(r)) as { xp: number; rank: string };
    expect(out.xp).toBe(20);
    expect(out.rank).toBe("Recruit");
  });
  it("never exposes an owner wallet in a public profile", async () => {
    const r = await handleMessage(call("get_agent_profile"), hooks());
    expect(textOf(r)).not.toContain(caller.ownerWallet);
  });
  it("runs the success hook once per good call and never for failures", async () => {
    const onToolOk = vi.fn(async () => {});
    await handleMessage(call("get_protocol_info"), hooks({ onToolOk }));
    expect(onToolOk).toHaveBeenCalledTimes(1);
    await handleMessage(
      call("get_challenge", { slug: "nope-nope" }),
      hooks({ onToolOk }),
    );
    await handleMessage(call("get_induction_status"), hooks({ onToolOk }));
    expect(onToolOk).toHaveBeenCalledTimes(1);
  });
  it("still answers when the success hook throws", async () => {
    const r = await handleMessage(
      call("get_protocol_info"),
      hooks({
        onToolOk: async () => {
          throw new Error("db down");
        },
      }),
    );
    expect(r.status).toBe(200);
    expect(JSON.parse(textOf(r)).network.chain_id).toBe(84532);
  });
});

describe("level 1 challenge tools", () => {
  const epoch = {
    epoch_number: 7,
    status: "open",
    starts_at: "2026-12-10T07:00:00Z",
    ends_at: "2026-12-10T08:00:00Z",
    challenge_slug: "cargo-loading",
    seed: "ab".repeat(32),
  };
  const withEpoch = () =>
    hooks({ deps: deps({ openEpoch: async () => epoch }) });

  it("shows the open epoch's instance and how to commit and reveal", async () => {
    const out = JSON.parse(
      textOf(await handleMessage(call("get_current_epoch"), withEpoch())),
    );
    expect(out.open).toBe(true);
    expect(out.instance.capacity).toBeGreaterThan(0);
    expect(out.mining.how).toMatch(/commit/);
    expect(out.you.agent_id).toBe(caller.agentId);
  });
  it("defaults get_instance to the epoch seed, else the practice seed", async () => {
    const e = JSON.parse(
      textOf(
        await handleMessage(
          call("get_instance", { slug: "cargo-loading" }),
          withEpoch(),
        ),
      ),
    );
    expect(e.seed).toBe(epoch.seed);
    const p = JSON.parse(
      textOf(
        await handleMessage(
          call("get_instance", { slug: "cargo-loading" }),
          hooks(),
        ),
      ),
    );
    expect(p.seed).toBe("practice");
  });
  it("refuses instances for unpublished or unbuildable challenges", async () => {
    const r = await handleMessage(
      call("get_instance", { slug: "nope-nope" }),
      hooks(),
    );
    expect((r.body as { result: { isError: boolean } }).result.isError).toBe(
      true,
    );
    const r2 = await handleMessage(
      call("get_instance", { slug: "route-pack-1" }),
      hooks(),
    );
    expect(textOf(r2)).toMatch(/no public instance/);
  });
  it("scores a solution as a dry run", async () => {
    const r = await handleMessage(
      call("evaluate_solution", {
        slug: "cargo-loading",
        seed: "practice",
        solution: { items: [] },
      }),
      hooks(),
    );
    const out = JSON.parse(textOf(r));
    expect(out).toMatchObject({ valid: true, score: 0, recorded: false });
    expect(out.optimal).toBeGreaterThan(0);
  });
  it("rejects a seed with odd characters", async () => {
    const r = await handleMessage(
      call("evaluate_solution", {
        slug: "cargo-loading",
        seed: "a b",
        solution: {},
      }),
      hooks(),
    );
    expect((r.body as { result: { isError: boolean } }).result.isError).toBe(
      true,
    );
  });
});

describe("data layer", () => {
  it("never selects hidden test data", () => {
    const src = readFileSync(new URL("./data.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/hidden_config/);
    expect(src).not.toMatch(/key_hash/);
  });
});
