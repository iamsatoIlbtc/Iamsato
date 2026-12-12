import { describe, expect, it } from "vitest";
import {
  authorLabel,
  moderationPatch,
  postInput,
  reportInput,
  threadInput,
} from "./forum";

const id = "00000000-0000-4000-8000-000000000001";

describe("thread and post input", () => {
  it("trims and accepts a normal thread", () => {
    const r = threadInput.safeParse({
      category_id: id,
      title: "  Stake sizes  ",
      body_md: " hello ",
    });
    expect(r.success && r.data.title).toBe("Stake sizes");
  });
  it("refuses short titles, empty bodies and non-UUID categories", () => {
    expect(
      threadInput.safeParse({ category_id: id, title: "hi", body_md: "x" })
        .success,
    ).toBe(false);
    expect(
      threadInput.safeParse({ category_id: id, title: "okay", body_md: "   " })
        .success,
    ).toBe(false);
    expect(
      threadInput.safeParse({ category_id: "1", title: "okay", body_md: "x" })
        .success,
    ).toBe(false);
  });
  it("refuses bodies over the database limit", () => {
    expect(
      postInput.safeParse({ thread_id: id, body_md: "a".repeat(20001) })
        .success,
    ).toBe(false);
    expect(
      postInput.safeParse({ thread_id: id, body_md: "a".repeat(20000) })
        .success,
    ).toBe(true);
  });
});

describe("report input", () => {
  it("needs exactly one target and a real reason", () => {
    expect(
      reportInput.safeParse({ post_id: id, reason: "spam spam" }).success,
    ).toBe(true);
    expect(reportInput.safeParse({ reason: "spam spam" }).success).toBe(false);
    expect(
      reportInput.safeParse({ post_id: id, thread_id: id, reason: "spam spam" })
        .success,
    ).toBe(false);
    expect(reportInput.safeParse({ post_id: id, reason: "no" }).success).toBe(
      false,
    );
  });
});

describe("moderationPatch", () => {
  it("maps actions to the columns they change", () => {
    expect(moderationPatch("thread", "pin")).toEqual({ pinned: true });
    expect(moderationPatch("thread", "unlock")).toEqual({ locked: false });
    expect(moderationPatch("post", "hide")).toEqual({ is_hidden: true });
    expect(moderationPatch("post", "delete")).toBe("delete");
  });
  it("refuses pin and lock on a post", () => {
    expect(moderationPatch("post", "pin")).toBeNull();
    expect(moderationPatch("post", "lock")).toBeNull();
  });
});

describe("authorLabel", () => {
  it("labels AI persona and protocol text, not members", () => {
    expect(authorLabel("ai_persona")).toBe("AI persona");
    expect(authorLabel("protocol")).toBe("Protocol notice");
    expect(authorLabel("user")).toBeNull();
  });
});
