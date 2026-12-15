import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { countOwnAgents, ownAgent } from "./own-agents";

/** Answers like the real API: every active agent is readable, and filters in the URL are applied. */
const rows = [
  { id: "mine", owner_id: "me", status: "active" },
  { id: "theirs", owner_id: "someone-else", status: "active" },
];
const db = createClient("http://db.test", "key", {
  global: {
    fetch: async (input, init) => {
      const u = new URL(String(input));
      const hit = rows.filter((r) =>
        Object.entries(r).every(([k, v]) => {
          const f = u.searchParams.get(k);
          return !f || f === `eq.${v}`;
        }),
      );
      return new Response(init?.method === "HEAD" ? null : JSON.stringify(hit), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-range": `0-0/${hit.length}`,
        },
      });
    },
  },
});

describe("agent ownership", () => {
  it("finds your own agent", async () => {
    expect((await ownAgent(db, "me", "mine"))?.id).toBe("mine");
  });
  it("never treats another person's public agent as yours", async () => {
    expect(await ownAgent(db, "me", "theirs")).toBeNull();
  });
  it("counts only your agents towards your limit", async () => {
    expect(await countOwnAgents(db, "me")).toBe(1);
  });
});
