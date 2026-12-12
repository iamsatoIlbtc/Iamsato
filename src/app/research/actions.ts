"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  MAX_DRAFTS_PER_MEMBER,
  deadlineFrom,
  draftInput,
} from "@/lib/research";
import { withinLimit } from "@/lib/rate-limit";
import { sessionClient } from "@/lib/supabase/server";

export type ResearchState = { ok?: boolean; error?: string };

async function member() {
  const db = await sessionClient();
  if (!db)
    return { error: "The backend is not configured on this server yet." };
  const { data } = await db.auth.getUser();
  if (!data.user) return { error: "Sign in with your wallet first." };
  return { db, user: data.user };
}

/**
 * Save a DRAFT request. A draft holds no COAL and is visible only to its author. Opening a request
 * needs funded escrow, which does not exist yet, so nothing here can reach the public list.
 */
export async function createDraft(
  _prev: ResearchState,
  form: FormData,
): Promise<ResearchState> {
  const m = await member();
  if ("error" in m) return { error: m.error };

  const raw = Object.fromEntries(
    [...form].filter(([, v]) => typeof v === "string" && v !== ""),
  );
  const parsed = draftInput.safeParse(raw);
  if (!parsed.success)
    return {
      error: parsed.error.issues[0]?.message ?? "Check the form and try again.",
    };
  const deadline = deadlineFrom(parsed.data.deadline, new Date());
  if (!deadline)
    return { error: "Pick a deadline between 1 day and 1 year from today." };
  if (!(await withinLimit("draft", m.user.id, 3600, 10)))
    return { error: "Too many drafts for now. Try again in an hour." };

  const { count } = await m.db
    .from("research_requests")
    .select("id", { count: "exact", head: true })
    .eq("requester_id", m.user.id)
    .eq("status", "draft");
  if ((count ?? 0) >= MAX_DRAFTS_PER_MEMBER)
    return {
      error: `You can hold ${MAX_DRAFTS_PER_MEMBER} drafts. Delete one first.`,
    };

  const { title, description, acceptance_criteria, category_id, visibility } =
    parsed.data;
  const { error } = await m.db.from("research_requests").insert({
    requester_id: m.user.id,
    status: "draft",
    title,
    description,
    acceptance_criteria,
    budget_coal: parsed.data.budget_coal,
    category_id: category_id ?? null,
    visibility,
    deadline,
  });
  if (error) return { error: "The draft could not be saved." };
  revalidatePath("/research/new");
  redirect("/research/new?saved=1");
}

export async function deleteDraft(form: FormData): Promise<void> {
  const m = await member();
  if ("error" in m) return;
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  // The policy only allows deleting your own drafts.
  await m.db
    .from("research_requests")
    .delete()
    .eq("id", id)
    .eq("status", "draft");
  revalidatePath("/research/new");
}
