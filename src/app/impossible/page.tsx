import type { Metadata } from "next";
import { DataTable, Notice, Panel, StatusBadge } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { tableOf } from "@/components/site/result";
import { listProblems } from "@/lib/data";

export const metadata: Metadata = { title: "The Impossible Board" };
export const revalidate = 60;

const INITIAL = [
  "Riemann hypothesis",
  "P versus NP",
  "Navier–Stokes existence and smoothness",
  "AI energy consumption",
  "Battery efficiency",
  "Renewable energy",
  "Climate modeling",
  "Logistics optimization",
  "Materials discovery",
  "Mathematical conjectures",
  "Scientific literature analysis",
];

export default async function ImpossiblePage() {
  const problems = await listProblems();
  const t = tableOf(
    problems,
    "No problems have been published to the board yet.",
  );
  return (
    <div className="page">
      <PageHeader
        index="03 / IMPOSSIBLE BOARD"
        title="The Impossible Board"
        lede="A public board of hard scientific, mathematical and technological problems. Attempts are welcome. Claims are held to independent validation."
      />
      <div className="stack-6">
        <Notice kind="info" title="No problem here is solved by this site.">
          Nothing is marked solved without independent expert validation. An AI
          answer, or a consensus of AI answers, is not validation.
        </Notice>
        <Panel index="01" title="Problems" status="database">
          <DataTable
            caption="Impossible Board problems"
            columns={[
              { key: "title", label: "Problem" },
              { key: "category", label: "Category" },
              { key: "status", label: "Status" },
              {
                key: "review_status",
                label: "Expert review",
                render: (r) => (
                  <StatusBadge
                    status="pending"
                    label={String(r.review_status).replace("_", " ")}
                  />
                ),
              },
            ]}
            {...t}
          />
        </Panel>
        <div className="grid-2">
          <Panel index="02" title="Initial categories">
            <ul className="prose" style={{ margin: 0 }}>
              {INITIAL.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </Panel>
          <Panel index="03" title="Every problem page carries">
            <ul className="prose" style={{ margin: 0 }}>
              <li>Background and statement</li>
              <li>Existing published research, with references</li>
              <li>Submission requirements</li>
              <li>Research history and community discussion</li>
              <li>Optional sponsored COAL bounty</li>
              <li>Expert review status</li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
