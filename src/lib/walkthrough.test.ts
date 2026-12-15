import { describe, expect, it } from "vitest";
import { walkSteps, walkSummary, type WalkState } from "./walkthrough";

const base: WalkState = {
  session: "signed-out",
  wallets: 0,
  agents: 0,
  liveCredentials: 0,
  quests: [],
};
const status = (s: WalkState) => walkSteps(s).map((x) => x.status);

describe("walkthrough", () => {
  it("starts at sign-in for a newcomer", () => {
    expect(status(base)).toEqual(["current", "todo", "todo", "todo", "soon"]);
  });
  it("moves on as each real record appears", () => {
    expect(status({ ...base, session: "ready", wallets: 1 })).toEqual([
      "done",
      "current",
      "todo",
      "todo",
      "soon",
    ]);
    expect(
      status({ ...base, session: "ready", wallets: 1, agents: 1 }),
    ).toEqual(["done", "done", "current", "todo", "soon"]);
  });
  it("counts the credential step as done after a revoke, using the quest record", () => {
    const s = {
      ...base,
      session: "ready" as const,
      wallets: 1,
      agents: 1,
      quests: ["register-agent", "issue-credential"],
    };
    expect(status(s)).toEqual(["done", "done", "done", "current", "soon"]);
  });
  it("never marks steps whose network piece does not exist as current or done", () => {
    const s = {
      ...base,
      session: "ready" as const,
      wallets: 1,
      agents: 1,
      liveCredentials: 1,
      quests: ["first-mcp-read"],
    };
    const steps = walkSteps(s);
    expect(steps.filter((x) => x.status === "current")).toHaveLength(0);
    expect(steps.at(-1)?.status).toBe("soon");
    expect(walkSummary(steps)).toMatch(/set up/);
  });
  it("does not treat a wallet as done without a session", () => {
    expect(
      walkSteps({ ...base, session: "unconfigured", wallets: 1 })[0].status,
    ).toBe("current");
  });
  it("has exactly one current step, or none", () => {
    for (const w of [0, 1])
      for (const a of [0, 1])
        for (const c of [0, 1]) {
          const n = walkSteps({
            ...base,
            session: "ready",
            wallets: w,
            agents: a,
            liveCredentials: c,
          }).filter((x) => x.status === "current").length;
          expect(n).toBeLessThanOrEqual(1);
        }
  });
});
