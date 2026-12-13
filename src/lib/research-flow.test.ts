import { describe, expect, it } from "vitest";
import { friendlyError, researchActions, stepInput, workInput } from "./research";

const now = new Date("2026-12-12T00:00:00Z");
const req = (status: string, deadline = "2026-12-20T00:00:00Z") => ({ status, deadline });
const asker = { signedIn: true, isRequester: true, isAssigned: false };
const solver = { signedIn: true, isRequester: false, isAssigned: true };
const other = { signedIn: true, isRequester: false, isAssigned: false };
const nobody = { signedIn: false, isRequester: false, isAssigned: false };
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

describe("researchActions", () => {
  it("lets outsiders propose only while open and in time", () => {
    expect(researchActions(req("open"), other, null, now).propose).toBe(true);
    expect(researchActions(req("open"), nobody, null, now).propose).toBe(false);
    expect(researchActions(req("open"), asker, null, now).propose).toBe(false);
    expect(researchActions(req("open", "2026-12-01T00:00:00Z"), other, null, now).propose).toBe(false);
  });
  it("makes the solver wait 7 days to dispute and closes it after 37", () => {
    const at = (d: number, v = solver) => researchActions(req("submitted"), v, daysAgo(d), now);
    expect(at(1).dispute).toBe(false);
    expect(at(8).dispute).toBe(true);
    expect(at(1, asker).dispute).toBe(true);
    expect(at(38).dispute).toBe(false);
    expect(at(38, asker).cancel).toBe(true);
    expect(at(36, asker).cancel).toBe(false);
  });
  it("cancels work in progress only after the deadline", () => {
    expect(researchActions(req("in_progress"), asker, null, now).cancel).toBe(false);
    expect(researchActions(req("in_progress", "2026-12-01T00:00:00Z"), asker, null, now).cancel).toBe(true);
  });
  it("offers nothing to change once accepted", () => {
    expect(Object.values(researchActions(req("accepted"), asker, daysAgo(1), now))).not.toContain(true);
  });
});

describe("inputs", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  it("allows only listed steps", () => {
    expect(stepInput.safeParse({ step: "publish", id }).success).toBe(true);
    expect(stepInput.safeParse({ step: "erase_account", id }).success).toBe(false);
    expect(stepInput.safeParse({ step: "dispute", id, reason: "too short" }).success).toBe(false);
  });
  it("accepts only https links for work", () => {
    const base = { request_id: id, proposal_id: id, title: "T" };
    expect(workInput.safeParse({ ...base, artifact_url: "https://example.org/a" }).success).toBe(true);
    expect(workInput.safeParse({ ...base, artifact_url: "javascript:alert(1)" }).success).toBe(false);
    expect(workInput.safeParse({ ...base, artifact_url: "http://example.org" }).success).toBe(false);
  });
});

describe("friendlyError", () => {
  it("shows our own messages and hides database internals", () => {
    expect(friendlyError({ code: "P0001", message: "The deadline has passed." })).toBe("The deadline has passed.");
    expect(friendlyError({ code: "42501", message: "new row violates row-level security policy" })).toMatch(/not allowed/);
    expect(friendlyError({ code: "XX000", message: "stack trace" })).toMatch(/not allowed/);
    expect(friendlyError({ code: "23505", message: "dup key" })).toMatch(/already/);
  });
});
