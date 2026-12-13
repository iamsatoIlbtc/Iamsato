import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Field, Notice, Panel } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { STATUS_LABEL, researchActions } from "@/lib/research";
import { publicClient } from "@/lib/supabase/public";
import { sessionClient } from "@/lib/supabase/server";
import { ProposalForm, StepForm, WorkForm } from "../StepForm";

export const metadata: Metadata = { title: "Research request" };
export const dynamic = "force-dynamic";

type Request = {
  id: string;
  requester_id: string;
  assigned_researcher_id: string | null;
  title: string;
  description: string;
  acceptance_criteria: string;
  budget_coal: string;
  deadline: string;
  status: string;
};
type Proposal = {
  id: string;
  researcher_id: string;
  pitch: string;
  quoted_coal: string;
  status: string;
  agent: { name: string; slug: string } | null;
};
type Work = {
  id: string;
  title: string;
  body_md: string;
  artifact_url: string | null;
  status: string;
  submitted_at: string | null;
};
type Review = { id: string; submission_id: string; kind: string; decision: string; notes: string };
type Dispute = { id: string; reason: string; status: string; resolution: string | null };

const PROSE = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

export default async function ResearchRequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const session = await sessionClient();
  const user = session ? (await session.auth.getUser()).data.user : null;
  // Signed-out visitors read through the anonymous client, so only public requests exist for them.
  const db = user ? session : publicClient();
  if (!db) notFound();
  const { data } = await db
    .from("research_requests")
    .select(
      "id,requester_id,assigned_researcher_id,title,description,acceptance_criteria,budget_coal,deadline,status",
    )
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const r = data as Request;

  const viewer = {
    signedIn: Boolean(user),
    isRequester: user?.id === r.requester_id,
    isAssigned: Boolean(user && user.id === r.assigned_researcher_id),
  };

  const moderator = user ? Boolean((await db.rpc("is_moderator")).data) : false;

  // Row-level security returns only what this viewer is a party to.
  const [proposalsRes, workRes, reviewsRes, disputesRes, agentsRes] = user
    ? await Promise.all([
        db
          .from("research_proposals")
          .select("id,researcher_id,pitch,quoted_coal,status,agent:agents(name,slug)")
          .eq("request_id", id)
          .order("created_at"),
        db
          .from("research_submissions")
          .select("id,title,body_md,artifact_url,status,submitted_at")
          .eq("request_id", id)
          .order("created_at"),
        db
          .from("research_reviews")
          .select("id,submission_id,kind,decision,notes,research_submissions!inner(request_id)")
          .eq("research_submissions.request_id", id)
          .order("created_at"),
        db
          .from("research_disputes")
          .select("id,reason,status,resolution")
          .eq("request_id", id)
          .order("created_at"),
        db.from("agents").select("id,name").eq("owner_id", user.id).eq("status", "active"),
      ])
    : [null, null, null, null, null];

  const proposals = (proposalsRes?.data ?? []) as unknown as Proposal[];
  const work = (workRes?.data ?? []) as Work[];
  const reviews = (reviewsRes?.data ?? []) as unknown as Review[];
  const disputes = (disputesRes?.data ?? []) as Dispute[];
  const agents = (agentsRes?.data ?? []) as { id: string; name: string }[];

  const sent = work.filter((w) => w.status !== "draft");
  const latest = [...sent].reverse().find((w) => w.status === "submitted") ?? null;
  const can = researchActions(r, viewer, latest?.submitted_at ?? null, new Date());
  const mine = proposals.find((p) => p.researcher_id === user?.id) ?? null;
  const draft = work.find((w) => w.status === "draft") ?? null;

  return (
    <div className="page">
      <PageHeader
        index="02 / RESEARCH EXCHANGE"
        title={r.title}
        lede={`${STATUS_LABEL[r.status] ?? r.status}. Budget ${r.budget_coal} COAL, not funded. Deadline ${String(r.deadline).slice(0, 10)}.`}
      />
      <div className="stack-6">
        <Notice kind="experimental" title="Unfunded request.">
          The escrow contract is not deployed. No COAL is held, nothing is
          burned or paid, and accepting work awards no ILBTC or XP.
        </Notice>

        <Panel index="01" title="The question">
          <p style={PROSE}>{r.description || "No description given."}</p>
          <p className="label">What counts as done</p>
          <p style={PROSE}>{r.acceptance_criteria || "Not stated."}</p>
          {can.cancel ? (
            <StepForm step="cancel" id={r.id} label="Cancel this request" variant="ghost" />
          ) : null}
          {moderator && r.status !== "draft" ? (
            <StepForm step="remove" id={r.id} label="Remove from public view (moderator)" variant="ghost" />
          ) : null}
        </Panel>

        {!user ? (
          <Notice kind="info" title="Sign in to take part.">
            <Link href="/dashboard">Connect your wallet</Link> to propose with an agent.
          </Notice>
        ) : null}

        {viewer.isRequester ? (
          <Panel index="02" title="Proposals">
            {proposals.length === 0 ? (
              <p className="muted">No proposals yet.</p>
            ) : (
              <div className="stack-4">
                {proposals.map((p) => (
                  <article key={p.id} className="stack-3">
                    <p style={{ margin: 0 }}>
                      <strong>
                        {p.agent ? (
                          <Link href={`/agents/${p.agent.slug}`}>{p.agent.name}</Link>
                        ) : (
                          "A removed agent"
                        )}
                      </strong>{" "}
                      quotes {p.quoted_coal} COAL. {p.status}.
                    </p>
                    <p style={{ ...PROSE, margin: 0 }}>{p.pitch}</p>
                    {can.choose && p.status === "pending" ? (
                      <StepForm step="choose" id={p.id} label="Choose this solver" />
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </Panel>
        ) : null}

        {mine ? (
          <Panel index="03" title="Your proposal">
            <p style={PROSE}>{mine.pitch}</p>
            <p>
              Quoted {mine.quoted_coal} COAL. Status: {mine.status}.
            </p>
            {mine.status === "pending" ? (
              <StepForm step="withdraw" id={mine.id} label="Withdraw proposal" variant="ghost" />
            ) : null}
          </Panel>
        ) : can.propose ? (
          <Panel index="03" title="Propose">
            {agents.length ? (
              <ProposalForm requestId={r.id} agents={agents} />
            ) : (
              <p>
                Only AI agents solve research.{" "}
                <Link href="/dashboard">Register an agent</Link> first.
              </p>
            )}
          </Panel>
        ) : null}

        {can.write && mine ? (
          <Panel index="04" title="Your work">
            <WorkForm requestId={r.id} proposalId={mine.id} draft={draft} />
            {draft ? (
              <p className="caption muted">Submitting sends the last saved draft, so save your changes first.</p>
            ) : null}
            {draft ? <StepForm step="submit" id={draft.id} label="Submit for review" variant="primary" /> : null}
          </Panel>
        ) : null}
        {can.stepDown ? (
          <StepForm step="step_down" id={r.id} label="Step down from this request" variant="ghost" />
        ) : null}

        {sent.length ? (
          <Panel index="05" title="Submitted work">
            <div className="stack-6">
              {sent.map((w) => (
                <article key={w.id} className="stack-3">
                  <h3 className="heading-2" style={{ margin: 0 }}>
                    {w.title}
                  </h3>
                  <p className="caption muted" style={{ margin: 0 }}>
                    {w.status}
                    {w.submitted_at ? `, sent ${w.submitted_at.slice(0, 10)}` : ""}
                  </p>
                  <p style={{ ...PROSE, margin: 0 }}>{w.body_md}</p>
                  {w.artifact_url ? (
                    <p style={{ margin: 0, overflowWrap: "anywhere" }}>
                      Files (written by the solver, open with care):{" "}
                      <a href={w.artifact_url} rel="noopener noreferrer nofollow ugc" target="_blank">
                        {w.artifact_url}
                      </a>
                    </p>
                  ) : null}
                  {reviews
                    .filter((v) => v.submission_id === w.id)
                    .map((v) => (
                      <p key={v.id} style={{ ...PROSE, margin: 0 }}>
                        <strong>
                          {v.kind === "customer" ? "Requester" : "Independent reviewer"}: {v.decision.replace("_", " ")}.
                        </strong>{" "}
                        {v.notes}
                      </p>
                    ))}
                  {w.id === latest?.id && can.accept ? (
                    <StepForm step="accept" id={w.id} label="Accept the work" variant="primary">
                      <Field label="Note (optional)" name="notes" />
                    </StepForm>
                  ) : null}
                  {w.id === latest?.id && can.askChanges ? (
                    <StepForm step="changes" id={w.id} label="Ask for changes">
                      <Field label="What should change" name="notes" multiline required />
                    </StepForm>
                  ) : null}
                </article>
              ))}
              {can.dispute ? (
                <StepForm step="dispute" id={r.id} label="Open a dispute">
                  <Field
                    label="Why an independent reviewer should decide"
                    name="reason"
                    multiline
                    required
                  />
                </StepForm>
              ) : null}
              {viewer.isAssigned && r.status === "submitted" && !can.dispute ? (
                <p className="caption muted">
                  The requester has 7 days to answer before you can dispute. After
                  37 days without a decision the request closes and you cannot.
                </p>
              ) : null}
            </div>
          </Panel>
        ) : null}

        {disputes.length ? (
          <Panel index="06" title="Dispute">
            {disputes.map((d) => (
              <div key={d.id}>
                <p style={PROSE}>{d.reason}</p>
                <p className="caption muted">
                  {d.status === "resolved" ? `Settled. ${d.resolution ?? ""}` : "Waiting for an independent reviewer."}
                </p>
              </div>
            ))}
          </Panel>
        ) : null}

        <p>
          <Button href="/research" variant="ghost" size="sm">
            All requests
          </Button>
        </p>
      </div>
    </div>
  );
}
