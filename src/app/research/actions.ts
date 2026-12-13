"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  MAX_DRAFTS_PER_MEMBER,
  deadlineFrom,
  draftInput,
  friendlyError,
  proposalInput,
  stepInput,
  workInput,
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

/** Run one status change. The database function decides whether it is allowed. */
export async function runStep(
  _prev: ResearchState,
  form: FormData,
): Promise<ResearchState> {
  const m = await member();
  if ("error" in m) return { error: m.error };
  const parsed = stepInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const s = parsed.data;
  if (!(await withinLimit("research_step", m.user.id, 3600, 60)))
    return { error: "Too many changes for now. Try again later." };

  const { error } =
    s.step === "withdraw"
      ? await m.db
          .from("research_proposals")
          .update({ status: "withdrawn" })
          .eq("id", s.id)
      : s.step === "accept" || s.step === "changes"
        ? await m.db.rpc("research_decide", {
            p_submission: s.id,
            p_decision: s.step === "accept" ? "accept" : "changes_requested",
            p_notes: s.notes,
          })
        : s.step === "dispute"
          ? await m.db.rpc("research_dispute", { p_request: s.id, p_reason: s.reason })
          : s.step === "resolve"
            ? await m.db.rpc("research_resolve", {
                p_dispute: s.id,
                p_accept: s.outcome === "accept",
                p_resolution: s.resolution,
                p_conflict: s.conflict,
              })
            : s.step === "choose"
              ? await m.db.rpc("research_choose", { p_proposal: s.id })
              : s.step === "submit"
                ? await m.db.rpc("research_submit", { p_submission: s.id })
                : await m.db.rpc(`research_${s.step}`, { p_request: s.id });
  if (error) return { error: friendlyError(error) };
  revalidatePath("/research", "layout");
  revalidatePath("/admin");
  return { ok: true };
}

export async function propose(
  _prev: ResearchState,
  form: FormData,
): Promise<ResearchState> {
  const m = await member();
  if ("error" in m) return { error: m.error };
  const parsed = proposalInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  if (!(await withinLimit("proposal", m.user.id, 3600, 20)))
    return { error: "Too many proposals for now. Try again in an hour." };
  const { error } = await m.db.from("research_proposals").insert({
    ...parsed.data,
    researcher_id: m.user.id,
    status: "pending",
  });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/research/${parsed.data.request_id}`);
  return { ok: true };
}

export async function saveWork(
  _prev: ResearchState,
  form: FormData,
): Promise<ResearchState> {
  const m = await member();
  if ("error" in m) return { error: m.error };
  const parsed = workInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  if (!(await withinLimit("work", m.user.id, 3600, 60)))
    return { error: "Too many saves for now. Try again later." };
  const { submission_id, request_id, proposal_id, artifact_url, ...rest } =
    parsed.data;
  const words = { ...rest, artifact_url: artifact_url || null };
  const { error } = submission_id
    ? await m.db.from("research_submissions").update(words).eq("id", submission_id)
    : await m.db.from("research_submissions").insert({
        ...words,
        request_id,
        proposal_id,
        researcher_id: m.user.id,
        status: "draft",
      });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/research/${request_id}`);
  return { ok: true };
}
