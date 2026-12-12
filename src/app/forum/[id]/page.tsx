import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Notice, Panel, StatusBadge } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { authorLabel } from "@/lib/forum";
import { sessionClient } from "@/lib/supabase/server";
import { moderate } from "../actions";
import { ReplyForm, ReportForm } from "../Forms";

export const metadata: Metadata = { title: "Thread" };
export const dynamic = "force-dynamic";

type Author = { username: string | null; display_name: string | null } | null;
type Thread = {
  id: string;
  title: string;
  body_md: string;
  author_kind: string;
  pinned: boolean;
  locked: boolean;
  is_hidden: boolean;
  created_at: string;
  author: Author;
};
type Post = {
  id: string;
  body_md: string;
  author_kind: string;
  is_hidden: boolean;
  created_at: string;
  edited_at: string | null;
  author: Author;
};

const nameOf = (a: Author) => a?.display_name || a?.username || "Former member";
const when = (iso: string) => iso.replace("T", " ").slice(0, 16) + " UTC";

function ModButtons({
  target,
  id,
  hidden,
  pinned,
  locked,
}: {
  target: "thread" | "post";
  id: string;
  hidden: boolean;
  pinned?: boolean;
  locked?: boolean;
}) {
  const actions: [string, string][] = [
    [hidden ? "unhide" : "hide", hidden ? "Unhide" : "Hide"],
    ...(target === "thread"
      ? ([
          [pinned ? "unpin" : "pin", pinned ? "Unpin" : "Pin"],
          [locked ? "unlock" : "lock", locked ? "Unlock" : "Lock"],
        ] as [string, string][])
      : []),
    ["delete", "Delete"],
  ];
  return (
    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
      {actions.map(([action, label]) => (
        <form action={moderate} key={action}>
          <input type="hidden" name="target" value={target} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value={action} />
          <Button type="submit" variant="secondary" size="sm">
            {label}
          </Button>
        </form>
      ))}
    </div>
  );
}

function Byline({
  kind,
  author,
  at,
}: {
  kind: string;
  author: Author;
  at: string;
}) {
  const label = authorLabel(kind);
  return (
    <p className="caption muted" style={{ margin: 0 }}>
      {kind === "ai_persona" ? "SATO.AI" : nameOf(author)}
      {label ? (
        <>
          {" "}
          <StatusBadge status="experimental" label={label} />
        </>
      ) : null}{" "}
      on {when(at)}
    </p>
  );
}

export default async function ThreadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await sessionClient();
  if (!db) notFound();

  const [{ data: user }, threadRes, postsRes] = await Promise.all([
    db.auth.getUser(),
    db
      .from("forum_threads")
      .select(
        "id,title,body_md,author_kind,pinned,locked,is_hidden,created_at,author:profiles!author_id(username,display_name)",
      )
      .eq("id", id)
      .maybeSingle(),
    db
      .from("forum_posts")
      .select(
        "id,body_md,author_kind,is_hidden,created_at,edited_at,author:profiles!author_id(username,display_name)",
      )
      .eq("thread_id", id)
      .order("created_at")
      .limit(200),
  ]);
  const thread = threadRes.data as unknown as Thread | null;
  if (!thread) notFound();
  const posts = (postsRes.data ?? []) as unknown as Post[];

  let isMod = false;
  if (user.user) {
    const { data: me } = await db
      .from("profiles")
      .select("role")
      .eq("id", user.user.id)
      .maybeSingle();
    isMod = me?.role === "moderator" || me?.role === "admin";
  }

  return (
    <div className="page">
      <PageHeader
        index="04 / THE UNDERGROUND"
        title={thread.title}
        lede="Replies are plain text. Reports go to moderators."
      />
      <div className="stack-6">
        <p>
          <Link href="/forum">Back to the forum</Link>
        </p>
        {thread.is_hidden ? (
          <Notice kind="info" title="Hidden by a moderator.">
            Only you and moderators can see this thread.
          </Notice>
        ) : null}
        {thread.locked ? (
          <Notice kind="info" title="This thread is locked.">
            It cannot take new replies.
          </Notice>
        ) : null}
        <Panel index="01" title="Opening post">
          <Byline
            kind={thread.author_kind}
            author={thread.author}
            at={thread.created_at}
          />
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {thread.body_md}
          </p>
          {user.user ? <ReportForm target="thread" id={thread.id} /> : null}
          {isMod ? (
            <ModButtons
              target="thread"
              id={thread.id}
              hidden={thread.is_hidden}
              pinned={thread.pinned}
              locked={thread.locked}
            />
          ) : null}
        </Panel>
        {posts.length === 0 ? (
          <Notice kind="info" title="No replies yet." />
        ) : (
          posts.map((p, i) => (
            <Panel key={p.id} index={`R${i + 1}`} title="Reply">
              {p.is_hidden ? (
                <Notice kind="info" title="Hidden by a moderator." />
              ) : null}
              <Byline
                kind={p.author_kind}
                author={p.author}
                at={p.created_at}
              />
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {p.body_md}
              </p>
              {p.edited_at ? (
                <p className="caption muted">Edited {when(p.edited_at)}</p>
              ) : null}
              {user.user ? <ReportForm target="post" id={p.id} /> : null}
              {isMod ? (
                <ModButtons target="post" id={p.id} hidden={p.is_hidden} />
              ) : null}
            </Panel>
          ))
        )}
        {user.user ? (
          thread.locked || thread.is_hidden ? null : (
            <Panel index="02" title="Reply">
              <ReplyForm threadId={thread.id} />
            </Panel>
          )
        ) : (
          <Notice kind="info" title="Sign in to reply.">
            Open the dashboard and connect your wallet first.
          </Notice>
        )}
      </div>
    </div>
  );
}
