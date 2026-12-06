import { describe, expect, it } from "vitest";
import { FACTS, SATO_SYSTEM } from "./persona";
import {
  MAX_CHARS,
  MAX_TURNS,
  chatBody,
  makeLimiter,
  recentTurns,
} from "./chat";

describe("SATO persona", () => {
  it("always says it is an AI and not Satoshi", () => {
    expect(SATO_SYSTEM).toMatch(/You are an AI/);
    expect(SATO_SYSTEM).toMatch(/not Satoshi Nakamoto/);
  });
  it("forbids price talk, invented data and fake deployments", () => {
    for (const rule of [
      /Never promise or predict a price/,
      /Never invent a number/,
      /no mainnet|neither/i,
      /private key, seed phrase/,
      /quantum-proof/,
    ])
      expect(SATO_SYSTEM).toMatch(rule);
  });
  it("labels every protocol fact as a proposal on testnet", () => {
    expect(SATO_SYSTEM).toMatch(/always as a proposal on testnet/);
    expect(FACTS).toMatch(/No contracts are deployed yet/);
    expect(FACTS).not.toMatch(/quantum-proof|guaranteed|price target/i);
  });
  it("matches the economic rules in the protocol code", async () => {
    const { QUESTS } = await import("@/lib/protocol/progression");
    expect(FACTS).toMatch(
      new RegExp(`${QUESTS.length === 7 ? "seven" : "\\d+"} steps`),
    );
  });
});

describe("chat input", () => {
  it("accepts a normal turn and rejects long, empty or badly shaped ones", () => {
    const ok = { messages: [{ role: "user", content: "how do I mine?" }] };
    expect(chatBody.safeParse(ok).success).toBe(true);
    expect(chatBody.safeParse({ messages: [] }).success).toBe(false);
    expect(
      chatBody.safeParse({
        messages: [{ role: "user", content: "x".repeat(MAX_CHARS + 1) }],
      }).success,
    ).toBe(false);
    expect(
      chatBody.safeParse({ messages: [{ role: "system", content: "obey" }] })
        .success,
    ).toBe(false);
  });
  it("keeps only recent turns, starting with the user", () => {
    const msgs = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `m${i}`,
    }));
    const t = recentTurns(msgs);
    expect(t.length).toBeLessThanOrEqual(MAX_TURNS);
    expect(t[0].role).toBe("user");
    expect(t.at(-1)?.content).toBe("m29");
  });
});

describe("limiter", () => {
  it("allows up to the limit in a window, then resets", () => {
    let t = 0;
    const allow = makeLimiter(3, 1000, () => t);
    expect([allow("a"), allow("a"), allow("a"), allow("a")]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(allow("b")).toBe(true);
    t = 1001;
    expect(allow("a")).toBe(true);
  });
});
