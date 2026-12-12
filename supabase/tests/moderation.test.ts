import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ADMIN, U1, U2, as, freshDb, makeUser } from "./harness";

let db: PGlite;
let thread: string;
let post: string;
const MOD = "00000000-0000-4000-8000-0000000000bb";
const q = (sql: string, params?: unknown[]) => db.query(sql, params);
const asUser = <T>(uid: string, fn: () => Promise<T>) =>
  as(db, { role: "authenticated", uid }, fn);

async function audit(action: string) {
  const r = await q(
    "select actor_id, actor_kind, target_id, details from public.audit_logs where action = $1 order by id",
    [action],
  );
  return r.rows as {
    actor_id: string;
    actor_kind: string;
    target_id: string;
    details: Record<string, unknown>;
  }[];
}

beforeAll(async () => {
  db = await freshDb();
  for (const u of [U1, U2, ADMIN, MOD]) await makeUser(db, u);
  await q("update public.profiles set role = 'admin' where id = $1", [ADMIN]);
  await q("update public.profiles set role = 'moderator' where id = $1", [MOD]);
  const cat = (
    await q("select id from public.forum_categories where slug = 'general'")
  ).rows[0] as { id: string };
  thread = (
    (
      await asUser(U1, () =>
        q(
          "insert into public.forum_threads (category_id, author_id, title, body_md) values ($1, $2, 'A thread', 'body') returning id",
          [cat.id, U1],
        ),
      )
    ).rows[0] as { id: string }
  ).id;
  post = (
    (
      await asUser(U2, () =>
        q(
          "insert into public.forum_posts (thread_id, author_id, body_md) values ($1, $2, 'a reply') returning id",
          [thread, U2],
        ),
      )
    ).rows[0] as { id: string }
  ).id;
});
afterAll(async () => {
  await db.close();
});

describe("moderation audit", () => {
  it("records a moderator hiding a post, with who and what", async () => {
    await asUser(MOD, () =>
      q("update public.forum_posts set is_hidden = true where id = $1", [post]),
    );
    const rows = await audit("forum_posts_moderated");
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(MOD);
    expect(rows[0].target_id).toBe(post);
    expect(rows[0].details).toMatchObject({ is_hidden: true, author_id: U2 });
  });

  it("marks admin actions as admin", async () => {
    await asUser(ADMIN, () =>
      q(
        "update public.forum_threads set pinned = true, locked = true where id = $1",
        [thread],
      ),
    );
    const rows = await audit("forum_threads_moderated");
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_kind).toBe("admin");
    expect(rows[0].details).toMatchObject({ pinned: true, locked: true });
  });

  it("does not log an author editing their own text", async () => {
    await q("update public.forum_threads set locked = false where id = $1", [
      thread,
    ]);
    await asUser(U1, () =>
      q("update public.forum_threads set body_md = 'edited' where id = $1", [
        thread,
      ]),
    );
    expect(await audit("forum_threads_moderated")).toHaveLength(1);
  });

  it("logs a moderator rewriting someone else's text", async () => {
    await asUser(MOD, () =>
      q("update public.forum_threads set body_md = 'cleaned' where id = $1", [
        thread,
      ]),
    );
    const rows = await audit("forum_threads_moderated");
    expect(rows).toHaveLength(2);
    expect(rows[1].details).toMatchObject({ body_edited_by_moderator: true });
  });

  it("does not log service-role maintenance as moderation", async () => {
    await as(db, { role: "service_role" }, () =>
      q("update public.forum_posts set is_hidden = false where id = $1", [
        post,
      ]),
    );
    expect(await audit("forum_posts_moderated")).toHaveLength(1);
  });

  it("logs a moderator deleting a post", async () => {
    const victim = (
      (
        await asUser(U2, () =>
          q(
            "insert into public.forum_posts (thread_id, author_id, body_md) values ($1, $2, 'spam') returning id",
            [thread, U2],
          ),
        )
      ).rows[0] as { id: string }
    ).id;
    await asUser(MOD, () =>
      q("delete from public.forum_posts where id = $1", [victim]),
    );
    const rows = await audit("forum_posts_deleted");
    expect(rows).toHaveLength(1);
    expect(rows[0].target_id).toBe(victim);
  });

  it("logs closing a report and nothing else on it", async () => {
    const rep = (
      (
        await asUser(U1, () =>
          q(
            "insert into public.forum_reports (post_id, reporter_id, reason) values ($1, $2, 'this is spam') returning id",
            [post, U1],
          ),
        )
      ).rows[0] as { id: string }
    ).id;
    await asUser(MOD, () =>
      q("update public.forum_reports set status = 'actioned' where id = $1", [
        rep,
      ]),
    );
    const rows = await audit("forum_report_actioned");
    expect(rows).toHaveLength(1);
    expect(rows[0].target_id).toBe(rep);
  });

  it("lets only admins read the log, and nobody rewrite it", async () => {
    const asMod = await asUser(MOD, () =>
      q("select count(*)::int as n from public.audit_logs"),
    );
    expect((asMod.rows[0] as { n: number }).n).toBe(0);
    const asAdmin = await asUser(ADMIN, () =>
      q("select count(*)::int as n from public.audit_logs"),
    );
    expect((asAdmin.rows[0] as { n: number }).n).toBeGreaterThan(3);
    await expect(
      as(db, { role: "service_role" }, () =>
        q("delete from public.audit_logs"),
      ),
    ).rejects.toThrow(/append-only/);
  });
});

describe("reports", () => {
  it("lets a member report a post only once", async () => {
    await asUser(U2, () =>
      q(
        "insert into public.forum_reports (post_id, reporter_id, reason) values ($1, $2, 'first report')",
        [post, U2],
      ),
    );
    await expect(
      asUser(U2, () =>
        q(
          "insert into public.forum_reports (post_id, reporter_id, reason) values ($1, $2, 'second report')",
          [post, U2],
        ),
      ),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it("keeps a member from closing reports", async () => {
    await expect(
      asUser(U2, () =>
        q("update public.forum_reports set status = 'dismissed'"),
      ),
    ).resolves.toBeTruthy();
    const open = await q(
      "select count(*)::int as n from public.forum_reports where status = 'dismissed'",
    );
    expect((open.rows[0] as { n: number }).n).toBe(0);
  });
});
