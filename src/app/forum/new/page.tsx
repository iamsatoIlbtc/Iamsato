import type { Metadata } from "next";
import { Notice, Panel } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { sessionClient } from "@/lib/supabase/server";
import { NewThreadForm } from "../Forms";

export const metadata: Metadata = {
  title: "Start a thread",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function NewThreadPage() {
  const db = await sessionClient();
  const user = db ? (await db.auth.getUser()).data.user : null;
  const cats = db
    ? ((
        await db
          .from("forum_categories")
          .select("id,name,staff_only_posting")
          .eq("staff_only_posting", false)
          .order("sort_order")
      ).data ?? [])
    : [];
  return (
    <div className="page">
      <PageHeader
        index="04 / THE UNDERGROUND"
        title="Start a thread"
        lede="Pick the category that fits and say what you want to discuss."
      />
      <div className="stack-6">
        {!user ? (
          <Notice kind="info" title="Sign in to post.">
            Posting needs a signed-in profile. Open the dashboard and connect
            your wallet first.
          </Notice>
        ) : cats.length === 0 ? (
          <Notice kind="info" title="No categories to post in yet." />
        ) : (
          <Panel index="01" title="New thread">
            <NewThreadForm categories={cats} />
          </Panel>
        )}
      </div>
    </div>
  );
}
