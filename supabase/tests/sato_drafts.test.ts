import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ADMIN, U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;
let thread: string;
const q = (sql: string, params?: unknown[]) => db.query(sql, params);
const asUser = <T>(uid: string, fn: () => Promise<T>) =>
  as(db, { role: "authenticated", uid }, fn);
const asServer = <T>(fn: () => Promise<T>) => as(db, { role: "service_role" }, fn);

async function draft(body = "The road is lit.") {
  return (
    (
      await asServer(() =>
        q(
          "insert into public.sato_drafts (thread_id, body, model) values ($1, $2, 'test') returning id",
          [thread, body],
        ),
      )
    ).rows[0] as { id: string }
  ).id;
}

beforeAll(async () => {
  db = await freshDb();
  for (const u of [U1, U2, ADMIN]) await makeUser(db, u);
  await q("update public.profiles set role = 'admin' where id = $1", [ADMIN]);
  const cat = (await q("select id from public.forum_categories where slug = 'general'"))
    .rows[0] as { id: string };
  thread = (
    (
      await asUser(U1, () =>
        q(
          "insert into public.forum_threads (category_id, author_id, title, body_md) values ($1, $2, 'A question', 'How do I mine?') returning id",
          [cat.id, U1],
        ),
      )
    ).rows[0] as { id: string }
  ).id;
});
afterAll(async () => {
  await db.close();
});

describe("SATO.AI drafts", () => {
  it("can be written only by the server, never by a member or the public", async () => {
    await expect(
      asUser(U1, () =>
        q("insert into public.sato_drafts (thread_id, body) values ($1, 'x')", [thread]),
      ),
    ).rejects.toThrow();
    await expect(
      as(db, { role: "anon" }, () =>
        q("insert into public.sato_drafts (thread_id, body) values ($1, 'x')", [thread]),
      ),
    ).rejects.toThrow();
  });

  it("is invisible to members and visible to an admin", async () => {
    const id = await draft("First draft");
    const member = await asUser(U1, () => q("select id from public.sato_drafts"));
    expect(member.rows).toHaveLength(0);
    const admin = await asUser(ADMIN, () =>
      q("select id from public.sato_drafts where id = $1", [id]),
    );
    expect(admin.rows).toHaveLength(1);
    await asUser(ADMIN, () => q("select public.sato_reject_draft($1)", [id]));
  });

  it("allows only one pending draft per thread", async () => {
    const id = await draft("One");
    await expect(draft("Two")).rejects.toThrow(/unique|duplicate/i);
    await asUser(ADMIN, () => q("select public.sato_reject_draft($1)", [id]));
    await expect(draft("Three")).resolves.toBeTruthy();
    const pending = (
      await q("select id from public.sato_drafts where status = 'pending'")
    ).rows[0] as { id: string };
    await asUser(ADMIN, () => q("select public.sato_reject_draft($1)", [pending.id]));
  });

  it("lets an admin edit the words of a waiting draft and nothing else", async () => {
    const id = await draft("Needs work");
    await asUser(ADMIN, () =>
      q("update public.sato_drafts set body = 'Better' where id = $1", [id]),
    );
    expect(
      ((await q("select body from public.sato_drafts where id = $1", [id])).rows[0] as {
        body: string;
      }).body,
    ).toBe("Better");
    await expect(
      asUser(ADMIN, () =>
        q("update public.sato_drafts set status = 'approved' where id = $1", [id]),
      ),
    ).rejects.toThrow();
    await asUser(ADMIN, () => q("select public.sato_reject_draft($1)", [id]));
  });

  it("publishes as an AI persona, records who approved, and audits it", async () => {
    const id = await draft("The furnace is cold until someone lights it.");
    const post = (
      (await asUser(ADMIN, () => q("select public.sato_publish_draft($1) as p", [id])))
        .rows[0] as { p: string }
    ).p;
    const row = (
      await q(
        "select author_kind, author_id, body_md from public.forum_posts where id = $1",
        [post],
      )
    ).rows[0] as { author_kind: string; author_id: string; body_md: string };
    expect(row).toMatchObject({ author_kind: "ai_persona", author_id: ADMIN });
    expect(row.body_md).toContain("furnace");
    const d = (
      await q("select status, reviewed_by, post_id from public.sato_drafts where id = $1", [id])
    ).rows[0] as { status: string; reviewed_by: string; post_id: string };
    expect(d).toMatchObject({ status: "approved", reviewed_by: ADMIN, post_id: post });
    const a = await q("select actor_id from public.audit_logs where action = 'sato_draft_published'");
    expect(a.rows).toHaveLength(1);
    await expect(
      asUser(ADMIN, () => q("select public.sato_publish_draft($1)", [id])),
    ).rejects.toThrow(/already reviewed/);
  });

  it("refuses to publish or reject for anyone who is not an admin", async () => {
    const id = await draft("Hold");
    await expect(asUser(U2, () => q("select public.sato_publish_draft($1)", [id]))).rejects.toThrow();
    await expect(asUser(U2, () => q("select public.sato_reject_draft($1)", [id]))).rejects.toThrow();
    await expect(
      as(db, { role: "anon" }, () => q("select public.sato_publish_draft($1)", [id])),
    ).rejects.toThrow();
    await asUser(ADMIN, () => q("select public.sato_reject_draft($1)", [id]));
  });

  it("will not publish into a locked thread", async () => {
    const id = await draft("Too late");
    await q("update public.forum_threads set locked = true where id = $1", [thread]);
    await expect(
      asUser(ADMIN, () => q("select public.sato_publish_draft($1)", [id])),
    ).rejects.toThrow(/locked/);
    await q("update public.forum_threads set locked = false where id = $1", [thread]);
    await asUser(ADMIN, () => q("select public.sato_reject_draft($1)", [id]));
  });
});

describe("SATO.AI auto-post", () => {
  const auto = (id: string) =>
    as(db, { role: "service_role" }, () => q("select public.sato_auto_publish($1) as p", [id]));
  const aThread = async () => {
    const cat = (await q("select id from public.forum_categories where slug = 'general'"))
      .rows[0] as { id: string };
    return (
      (
        await q(
          "insert into public.forum_threads (category_id, author_id, title, body_md) values ($1, $2, 'Test thread', 'body') returning id",
          [cat.id, U1],
        )
      ).rows[0] as { id: string }
    ).id;
  };
  const draftFor = async (t: string) =>
    (
      (
        await as(db, { role: "service_role" }, () =>
          q("insert into public.sato_drafts (thread_id, body) values ($1, 'The lantern is lit.') returning id", [t]),
        )
      ).rows[0] as { id: string }
    ).id;

  it("is off by default and refuses to post", async () => {
    const id = await draftFor(await aThread());
    await expect(auto(id)).rejects.toThrow(/off/);
  });

  it("only an admin can switch it, and members and the public cannot call the publisher", async () => {
    await expect(
      asUser(U1, () => q("select public.sato_set_auto_post(true)")),
    ).rejects.toThrow();
    const id = await draftFor(await aThread());
    await expect(asUser(ADMIN, () => q("select public.sato_auto_publish($1)", [id]))).rejects.toThrow();
    await expect(asUser(U1, () => q("select public.sato_auto_publish($1)", [id]))).rejects.toThrow();
  });

  it("posts as an AI persona under the admin who switched it on, and audits the switch and the post", async () => {
    await asUser(ADMIN, () => q("select public.sato_set_auto_post(true)"));
    const id = await draftFor(await aThread());
    const post = ((await auto(id)).rows[0] as { p: string }).p;
    const row = (
      await q("select author_kind, author_id from public.forum_posts where id = $1", [post])
    ).rows[0] as { author_kind: string; author_id: string };
    expect(row).toMatchObject({ author_kind: "ai_persona", author_id: ADMIN });
    const d = (await q("select status, auto_posted from public.sato_drafts where id = $1", [id]))
      .rows[0];
    expect(d).toMatchObject({ status: "approved", auto_posted: true });
    const a = await q(
      "select action from public.audit_logs where action in ('protocol_setting_changed','sato_draft_auto_published')",
    );
    expect(a.rows.length).toBeGreaterThanOrEqual(3);
  });

  it("stops at 10 a day and leaves the rest in the queue", async () => {
    let posted = 1; // one already posted in the previous test
    for (let i = 0; i < 12; i++) {
      const id = await draftFor(await aThread());
      try {
        await auto(id);
        posted++;
      } catch (e) {
        expect((e as Error).message).toMatch(/daily auto-post limit/);
      }
    }
    expect(posted).toBe(10);
    const waiting = await q("select count(*)::int as n from public.sato_drafts where status = 'pending'");
    expect((waiting.rows[0] as { n: number }).n).toBeGreaterThan(0);
  });

  it("stops the moment it is switched off, and when the author loses admin", async () => {
    await q("update public.sato_drafts set reviewed_at = now() - interval '2 days' where auto_posted");
    await asUser(ADMIN, () => q("select public.sato_set_auto_post(false)"));
    const id = await draftFor(await aThread());
    await expect(auto(id)).rejects.toThrow(/off/);
    await asUser(ADMIN, () => q("select public.sato_set_auto_post(true)"));
    await q("update public.profiles set role = 'user' where id = $1", [ADMIN]);
    await expect(auto(id)).rejects.toThrow(/no longer an admin/);
    await q("update public.profiles set role = 'admin' where id = $1", [ADMIN]);
  });
});
