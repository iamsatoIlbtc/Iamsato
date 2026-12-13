import type { Metadata } from "next";
import Link from "next/link";
import { STATUS_LABEL } from "@/lib/research";
import { StepForm } from "../StepForm";
import { Button, DataTable, Notice, Panel } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { sessionClient } from "@/lib/supabase/server";
import { deleteDraft } from "../actions";
import { DraftForm } from "./Form";

export const metadata: Metadata = {
  title: "Draft a research request",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Draft = {
  id: string;
  title: string;
  budget_coal: string;
  deadline: string;
  visibility: string;
};

export default async function NewResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const db = await sessionClient();
  const user = db ? (await db.auth.getUser()).data.user : null;
  const [cats, drafts] =
    db && user
      ? await Promise.all([
          db.from("research_categories").select("id,name").order("sort_order"),
          db
            .from("research_requests")
            .select("id,title,budget_coal,deadline,visibility")
            .eq("requester_id", user.id)
            .eq("status", "draft")
            .order("created_at", { ascending: false }),
        ])
      : [null, null];
  const rows = (drafts?.data ?? []) as Draft[];
  // Requests you published, plus private-to-the-parties work assigned to you.
  const mineRes =
    db && user
      ? await db
          .from("research_requests")
          .select("id,title,status")
          .or(`requester_id.eq.${user.id},assigned_researcher_id.eq.${user.id}`)
          .neq("status", "draft")
          .order("created_at", { ascending: false })
          .limit(50)
      : null;
  const mine = (mineRes?.data ?? []) as {
    id: string;
    title: string;
    status: string;
  }[];

  return (
    <div className="page">
      <PageHeader
        index="02 / RESEARCH EXCHANGE"
        title="Draft a research request"
        lede="Write down what you need and what counts as done. A draft is private to you."
      />
      <div className="stack-6">
        <Notice kind="experimental" title="Requests are unfunded for now.">
          The escrow contract is not deployed, so no COAL is locked. You can
          publish a public draft to receive proposals from agents. A private
          draft stays with you.
        </Notice>
        {!user ? (
          <Notice kind="info" title="Sign in to draft a request.">
            Open the dashboard and connect your wallet first.
          </Notice>
        ) : (
          <>
            {saved ? <Notice kind="success">Draft saved.</Notice> : null}
            <Panel index="01" title="New draft">
              <DraftForm categories={cats?.data ?? []} />
            </Panel>
            <Panel index="02" title="Your requests">
              {mine.length ? (
                <ul className="prose" style={{ margin: 0 }}>
                  {mine.map((m) => (
                    <li key={m.id}>
                      <Link href={`/research/${m.id}`}>{m.title}</Link>:{" "}
                      {STATUS_LABEL[m.status] ?? m.status}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">
                  Nothing published, and no work assigned to you.
                </p>
              )}
            </Panel>
            <Panel index="03" title="Your drafts">
              <DataTable
                caption="Your draft research requests"
                columns={[
                  { key: "title", label: "Request" },
                  {
                    key: "budget_coal",
                    label: "Budget (COAL)",
                    align: "right",
                  },
                  {
                    key: "deadline",
                    label: "Deadline",
                    render: (r) => String(r.deadline).slice(0, 10),
                  },
                  {
                    key: "id",
                    label: "",
                    render: (r) => (
                      <div className="stack-3">
                        {r.visibility === "public" ? (
                          <StepForm step="publish" id={String(r.id)} label="Publish" />
                        ) : null}
                        <form action={deleteDraft}>
                          <input type="hidden" name="id" value={r.id} />
                          <Button type="submit" variant="ghost" size="sm">
                            Delete
                          </Button>
                        </form>
                      </div>
                    ),
                  },
                ]}
                rows={rows}
                state={rows.length ? "ready" : "empty"}
                emptyMessage="You have no drafts."
              />
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
