import { generateText } from "ai";
import { adminClient } from "@/lib/supabase/admin";
import { cronAuthorised } from "@/lib/cron-auth";
import { SATO_SYSTEM } from "@/lib/sato/persona";
import {
  buildDraftPrompt,
  pickThreads,
  screenDraft,
  type PostForDraft,
  type ThreadForDraft,
} from "@/lib/sato/forum";

export const maxDuration = 120;

const MODEL = process.env.SATO_MODEL || "openai/gpt-5-mini";
const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Draft SATO.AI replies for threads that need one. Each draft waits in the admin panel for approval,
 * unless an admin has switched auto-post on; then the database publishes it (10 a day at most).
 * Protected by CRON_SECRET like the epoch tick.
 */
async function run(req: Request) {
  if (!cronAuthorised(req)) return reply(401, { error: "Not authorised." });
  const admin = adminClient();
  if (!admin) return reply(503, { error: "The backend is not configured." });

  const [threadsRes, pendingRes] = await Promise.all([
    admin
      .from("forum_threads")
      .select("id,title,body_md,author_kind,is_hidden,locked,last_post_at,created_at")
      .eq("is_hidden", false)
      .eq("locked", false)
      .order("last_post_at", { ascending: false })
      .limit(40),
    admin.from("sato_drafts").select("thread_id").eq("status", "pending"),
  ]);
  if (threadsRes.error || pendingRes.error)
    return reply(500, { error: "Could not read the forum." });
  const threads = (threadsRes.data ?? []) as ThreadForDraft[];

  const { data: recent, error: pe } = await admin
    .from("forum_posts")
    .select("thread_id,author_kind,body_md,is_hidden,created_at")
    .in("thread_id", threads.map((t) => t.id))
    .order("created_at", { ascending: true })
    .limit(1000);
  if (pe) return reply(500, { error: "Could not read replies." });

  const byThread = new Map<string, PostForDraft[]>();
  const latestKind = new Map<string, string>();
  for (const p of recent ?? []) {
    if (p.is_hidden) continue;
    byThread.set(p.thread_id, [...(byThread.get(p.thread_id) ?? []), p]);
    latestKind.set(p.thread_id, p.author_kind);
  }

  const chosen = pickThreads(
    threads,
    latestKind,
    new Set((pendingRes.data ?? []).map((d) => d.thread_id)),
    new Date(),
  );

  const { data: flag } = await admin
    .from("protocol_settings")
    .select("value")
    .eq("key", "sato_auto_post")
    .maybeSingle();
  const auto = flag?.value === true;

  const out = {
    considered: threads.length,
    auto_post: auto,
    drafted: 0,
    auto_posted: 0,
    dropped: 0,
    failed: 0,
  };
  for (const t of chosen) {
    try {
      const { text } = await generateText({
        model: MODEL,
        system: SATO_SYSTEM,
        prompt: buildDraftPrompt(t, byThread.get(t.id) ?? []),
        maxOutputTokens: 1200,
        providerOptions: { openai: { reasoningEffort: "low" } },
      });
      const screened = screenDraft(text);
      if (!screened.ok) {
        out.dropped++;
        continue;
      }
      const { data: row, error } = await admin
        .from("sato_drafts")
        .insert({ thread_id: t.id, body: screened.text, model: MODEL })
        .select("id")
        .single();
      if (error || !row) {
        out.failed++;
        continue;
      }
      out.drafted++;
      if (auto) {
        // If any database check refuses (daily limit, locked thread, author not an admin), the draft
        // simply stays in the review queue.
        const { error: pubError } = await admin.rpc("sato_auto_publish", {
          p_draft: row.id,
        });
        if (!pubError) out.auto_posted++;
      }
    } catch {
      out.failed++;
    }
  }
  return reply(200, out);
}

export const GET = run;
export const POST = run;
