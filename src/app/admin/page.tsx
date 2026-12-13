import type { Metadata } from "next";
import Link from "next/link";
import { Button, DataTable, Field, Notice, Panel, StateBlock } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import {
  EDITABLE_SETTINGS,
  describeAudit,
  type EditableKey,
} from "@/lib/admin";
import { sessionClient } from "@/lib/supabase/server";
import { closeReport } from "../forum/actions";
import { SettingForm } from "./Forms";
import { StepForm } from "../research/StepForm";
import { editDraft, publishDraft, rejectDraft, setAutoPost } from "./actions";

export const metadata: Metadata = {
  title: "Administration",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Report = {
  id: string;
  reason: string;
  created_at: string;
  thread: { id: string; title: string } | null;
  post: { id: string; thread_id: string; body_md: string } | null;
  reporter: { username: string | null } | null;
};
type Draft = {
  id: string;
  body: string;
  model: string;
  created_at: string;
  thread: { id: string; title: string } | null;
};
type AuditRow = {
  id: number;
  created_at: string;
  actor_kind: string;
  action: string;
  target_table: string | null;
  details: Record<string, unknown> | null;
};

const NOT_BUILT = [
  "Manage challenges and epochs (done by migration today)",
  "Manage announcements",
  "Monitor treasury (needs deployed contracts)",
  "Emergency pause (a contract function, not a website switch)",
];

function Denied() {
  return (
    <div className="page">
      <PageHeader
        index="18 / ADMIN"
        title="Administration"
        lede="Restricted. Operators only."
      />
      <Notice kind="error" title="Access denied.">
        This area needs a signed-in profile with the moderator or admin role.
        Nothing is shown and no controls are rendered.
      </Notice>
    </div>
  );
}

export default async function AdminPage() {
  const db = await sessionClient();
  const user = db ? (await db.auth.getUser()).data.user : null;
  if (!db || !user) return <Denied />;
  const { data: me } = await db
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const role = me?.role;
  if (role !== "admin" && role !== "moderator") return <Denied />;
  const isAdmin = role === "admin";

  const [reportsRes, settingsRes, auditRes, draftsRes, autoRes] = await Promise.all([
    db
      .from("forum_reports")
      .select(
        "id,reason,created_at,thread:forum_threads(id,title),post:forum_posts(id,thread_id,body_md),reporter:profiles!reporter_id(username)",
      )
      .eq("status", "open")
      .order("created_at")
      .limit(50),
    isAdmin
      ? db
          .from("protocol_settings")
          .select("key,value")
          .in("key", Object.keys(EDITABLE_SETTINGS))
      : Promise.resolve({ data: [] }),
    isAdmin
      ? db
          .from("audit_logs")
          .select("id,created_at,actor_kind,action,target_table,details")
          .order("id", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
    isAdmin
      ? db
          .from("sato_drafts")
          .select("id,body,model,created_at,thread:forum_threads(id,title)")
          .eq("status", "pending")
          .order("created_at")
          .limit(20)
      : Promise.resolve({ data: [] }),
    isAdmin
      ? db
          .from("protocol_settings")
          .select("value")
          .eq("key", "sato_auto_post")
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const drafts = (draftsRes.data ?? []) as unknown as Draft[];
  const autoOn = autoRes.data?.value === true;
  const disputesRes = isAdmin
    ? await db
        .from("research_disputes")
        .select("id,reason,request:research_requests(id,title)")
        .neq("status", "resolved")
        .order("created_at")
        .limit(20)
    : null;
  const disputes = (disputesRes?.data ?? []) as unknown as {
    id: string;
    reason: string;
    request: { id: string; title: string } | null;
  }[];
  const reports = (reportsRes.data ?? []) as unknown as Report[];
  const settings = new Map(
    (settingsRes.data ?? []).map((s) => [s.key, String(s.value)]),
  );
  const audit = (auditRes.data ?? []) as unknown as AuditRow[];

  return (
    <div className="page">
      <PageHeader
        index="18 / ADMIN"
        title="Administration"
        lede={`Signed in as ${role}. Every action here is written to the audit log by the database.`}
      />
      <div className="stack-6">
        <Panel index="01" title="Reported content">
          {reports.length === 0 ? (
            <StateBlock kind="empty" title="No open reports">
              Reports from members appear here.
            </StateBlock>
          ) : (
            <div className="stack-4">
              {reports.map((r) => {
                const threadId = r.thread?.id ?? r.post?.thread_id;
                return (
                  <article key={r.id} className="stack-3">
                    <p style={{ margin: 0 }}>
                      <strong>{r.thread ? r.thread.title : "A reply"}</strong>{" "}
                      reported by {r.reporter?.username ?? "a member"}
                    </p>
                    {r.post ? (
                      <blockquote
                        style={{
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r.post.body_md.slice(0, 400)}
                      </blockquote>
                    ) : null}
                    <p style={{ margin: 0 }}>Reason: {r.reason}</p>
                    <div
                      style={{
                        display: "flex",
                        gap: "0.5rem",
                        flexWrap: "wrap",
                      }}
                    >
                      {threadId ? (
                        <Button
                          href={`/forum/${threadId}`}
                          variant="ghost"
                          size="sm"
                        >
                          Open thread
                        </Button>
                      ) : null}
                      {(
                        [
                          ["actioned", "Mark handled"],
                          ["dismissed", "Dismiss"],
                        ] as const
                      ).map(([status, label]) => (
                        <form action={closeReport} key={status}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="status" value={status} />
                          <Button type="submit" variant="secondary" size="sm">
                            {label}
                          </Button>
                        </form>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <p className="caption muted">
            Hide, lock, pin or delete from the thread itself:{" "}
            <Link href="/forum">open the forum</Link>.
          </p>
        </Panel>

        {isAdmin ? (
          <Panel index="01b" title="SATO.AI reply drafts" status="experimental">
            <form action={setAutoPost} className="stack-3">
              <input type="hidden" name="on" value={autoOn ? "false" : "true"} />
              <p style={{ margin: 0 }}>
                <strong>Auto-post is {autoOn ? "ON" : "OFF"}.</strong>{" "}
                {autoOn
                  ? "Screened replies are posted without review, up to 10 a day, as an AI persona under your profile."
                  : "Every reply waits here for your approval."}
              </p>
              <Button type="submit" variant="secondary" size="sm">
                {autoOn ? "Turn auto-post off" : "Turn auto-post on"}
              </Button>
            </form>
            {drafts.length === 0 ? (
              <StateBlock kind="empty" title="No drafts waiting">
                A daily run drafts replies for threads that need one. Drafts that
                fail a check, or arrive past the daily limit, wait here.
              </StateBlock>
            ) : (
              <div className="stack-4">
                {drafts.map((d) => (
                  <article key={d.id} className="stack-3">
                    <p style={{ margin: 0 }}>
                      <strong>{d.thread?.title ?? "A thread"}</strong>{" "}
                      <span className="muted">drafted by {d.model || "a model"}</span>
                    </p>
                    <form action={editDraft} className="stack-3">
                      <input type="hidden" name="id" value={d.id} />
                      <label>
                        <span className="caption muted">Reply as SATO.AI (AI persona)</span>
                        <textarea
                          name="body"
                          defaultValue={d.body}
                          rows={6}
                          maxLength={2000}
                          style={{ width: "100%" }}
                        />
                      </label>
                      <Button type="submit" variant="ghost" size="sm">
                        Save wording
                      </Button>
                    </form>
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                      {d.thread ? (
                        <Button href={`/forum/${d.thread.id}`} variant="ghost" size="sm">
                          Open thread
                        </Button>
                      ) : null}
                      <form action={publishDraft}>
                        <input type="hidden" name="id" value={d.id} />
                        <Button type="submit" variant="secondary" size="sm">
                          Publish as AI persona
                        </Button>
                      </form>
                      <form action={rejectDraft}>
                        <input type="hidden" name="id" value={d.id} />
                        <Button type="submit" variant="ghost" size="sm">
                          Reject
                        </Button>
                      </form>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <p className="caption muted">
              Published replies are labelled as an AI persona and recorded in the
              audit log with your name as the approver.
            </p>
          </Panel>
        ) : null}

        {isAdmin ? (
          <Panel index="01c" title="Research disputes">
            {disputes.length === 0 ? (
              <StateBlock kind="empty" title="No open disputes">
                Disputed research waits here for an independent decision.
              </StateBlock>
            ) : (
              <div className="stack-4">
                {disputes.map((d) => (
                  <article key={d.id} className="stack-3">
                    <p style={{ margin: 0 }}>
                      {d.request ? (
                        <Link href={`/research/${d.request.id}`}>{d.request.title}</Link>
                      ) : (
                        "A request"
                      )}
                    </p>
                    <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0 }}>
                      {d.reason}
                    </p>
                    <StepForm step="resolve" id={d.id} label="Settle dispute">
                      <label className="ilb-field">
                        <span className="ilb-field__label">Outcome</span>
                        <select name="outcome" className="ilb-field__control">
                          <option value="accept">The work meets the criteria</option>
                          <option value="reject">It does not; close the request</option>
                        </select>
                      </label>
                      <Field label="Reasons" name="resolution" multiline required />
                      <Field
                        label="Your relationship to the two parties"
                        name="conflict"
                        required
                      />
                    </StepForm>
                  </article>
                ))}
              </div>
            )}
            <p className="caption muted">
              Open the request to read the work. You cannot settle a dispute you
              are a party to.
            </p>
          </Panel>
        ) : null}

        {isAdmin ? (
          <>
            <Panel index="02" title="Stake settings" status="proposed">
              <div className="grid-2">
                {(Object.keys(EDITABLE_SETTINGS) as EditableKey[]).map((k) => (
                  <SettingForm
                    key={k}
                    name={k}
                    label={EDITABLE_SETTINGS[k].label}
                    hint={EDITABLE_SETTINGS[k].hint}
                    current={settings.get(k) ?? ""}
                  />
                ))}
              </div>
            </Panel>
            <Panel index="03" title="Audit log">
              <DataTable
                caption="The 50 most recent audit entries"
                columns={[
                  {
                    key: "created_at",
                    label: "When",
                    render: (r) =>
                      String(r.created_at).replace("T", " ").slice(0, 19),
                  },
                  { key: "actor_kind", label: "By" },
                  { key: "action", label: "Action" },
                  {
                    key: "details",
                    label: "Detail",
                    render: (r) => describeAudit(r.action, r.details),
                  },
                ]}
                rows={audit}
                state={audit.length ? "ready" : "empty"}
                emptyMessage="Nothing has been recorded yet."
              />
            </Panel>
          </>
        ) : null}

        <Panel index={isAdmin ? "04" : "02"} title="Not built yet" tone="alert">
          <ul className="prose" style={{ margin: 0 }}>
            {NOT_BUILT.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
