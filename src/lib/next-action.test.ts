import { describe, expect, it } from "vitest";
import { nextAction, researchInbox, type InboxRequest } from "./next-action";

const now = new Date("2026-12-13T00:00:00Z");
const req = (over: Partial<InboxRequest>): InboxRequest => ({
  id: "r1",
  title: "A question",
  status: "open",
  deadline: "2026-12-20T00:00:00Z",
  requester_id: "me",
  assigned_researcher_id: null,
  pendingProposals: 0,
  ...over,
});
const inbox = (...r: InboxRequest[]) => researchInbox(r, "me", now);
const a = { id: "a1", name: "Kenji" };
const none = new Set<string>();
const has = new Set(["a1"]);

describe("researchInbox", () => {
  it("asks the requester to choose and to review", () => {
    expect(inbox(req({ pendingProposals: 2 }))[0]).toMatchObject({ needsYou: true, say: "2 proposals to choose from." });
    expect(inbox(req({ status: "submitted" }))[0].needsYou).toBe(true);
    expect(inbox(req({}))[0].needsYou).toBe(false);
  });
  it("asks the chosen solver to submit, then waits for the requester", () => {
    const solver = { requester_id: "x", assigned_researcher_id: "me" };
    expect(inbox(req({ ...solver, status: "in_progress" }))[0].needsYou).toBe(true);
    expect(inbox(req({ ...solver, status: "submitted" }))[0].needsYou).toBe(false);
  });
  it("leaves out other people's requests and finished ones", () => {
    expect(inbox(req({ requester_id: "x" }), req({ status: "accepted" }), req({ status: "cancelled" }))).toEqual([]);
  });
  it("puts what needs you first, then the soonest deadline", () => {
    expect(
      inbox(
        req({ id: "idle", deadline: "2026-12-14T00:00:00Z" }),
        req({ id: "later", status: "submitted", deadline: "2026-12-30T00:00:00Z" }),
        req({ id: "sooner", status: "submitted" }),
      ).map((i) => i.id),
    ).toEqual(["sooner", "later", "idle"]);
  });
});

describe("nextAction", () => {
  const go = (s: Partial<Parameters<typeof nextAction>[0]>) =>
    nextAction({ agents: [a], withCredential: none, connected: none, inbox: [], ...s }).id;
  it("walks a new account through setup", () => {
    expect(go({ agents: [] })).toBe("register");
    expect(go({})).toBe("credential");
    expect(go({ withCredential: has })).toBe("connect");
    expect(go({ withCredential: has, connected: has })).toBe("practise");
  });
  it("asks for a new credential when the only one was revoked", () => {
    expect(go({ connected: has })).toBe("credential");
  });
  it("puts people who are waiting ahead of setup", () => {
    expect(go({ agents: [], inbox: inbox(req({ status: "submitted" })) })).toBe("research");
  });
});
