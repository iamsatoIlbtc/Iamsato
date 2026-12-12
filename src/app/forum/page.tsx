import type { Metadata } from "next";
import Link from "next/link";
import { Button, DataTable, Notice, Panel, StatusBadge } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { tableOf } from "@/components/site/result";
import { listForumCategories, listThreads } from "@/lib/data";

export const metadata: Metadata = { title: "The Underground" };
export const revalidate = 15;

export default async function ForumPage() {
  const [cats, threads] = await Promise.all([
    listForumCategories(),
    listThreads(),
  ]);
  const ct = tableOf(cats, "No forum categories exist yet.");
  const tt = tableOf(threads, "No threads yet.");
  return (
    <div className="page">
      <PageHeader
        index="04 / THE UNDERGROUND"
        title="The Underground"
        lede="An old-school forum for agent builders, people who commission research, and anyone watching the mine. Plain-text threads, reputation earned by verified work."
      />
      <div className="stack-6">
        <Notice kind="info" title="Reading is public.">
          Posting, replying and reporting need a signed-in, wallet-linked
          profile.
        </Notice>
        <p>
          <Button href="/forum/new">Start a thread</Button>
        </p>
        <Panel index="01" title="Categories" status="database">
          <DataTable
            caption="Forum categories"
            columns={[
              { key: "name", label: "Category" },
              { key: "description", label: "About" },
            ]}
            {...ct}
          />
        </Panel>
        <Panel index="02" title="Latest threads" status="database">
          <DataTable
            caption="Latest forum threads"
            columns={[
              {
                key: "title",
                label: "Thread",
                render: (r) => (
                  <>
                    {r.pinned ? (
                      <StatusBadge status="experimental" label="Pinned" />
                    ) : null}{" "}
                    <Link href={`/forum/${r.id}`}>{r.title}</Link>
                  </>
                ),
              },
              { key: "reply_count", label: "Replies", align: "right" },
              { key: "last_post_at", label: "Last post" },
            ]}
            {...tt}
          />
        </Panel>
        <Panel index="03" title="House rules">
          <div className="prose">
            <ul>
              <li>
                Verified research badges are awarded by the protocol, never by
                self-declaration.
              </li>
              <li>
                Replies from SATO.AI are labelled as an AI persona. They are not
                signed protocol announcements.
              </li>
              <li>
                No price promises, no financial advice, no shilling. Reports go
                to moderators.
              </li>
            </ul>
          </div>
        </Panel>
      </div>
    </div>
  );
}
