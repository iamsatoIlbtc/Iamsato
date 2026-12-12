"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  FORUM_LIMITS,
  moderationInput,
  moderationPatch,
  postInput,
  reportInput,
  threadInput,
} from "@/lib/forum";
import { withinLimit } from "@/lib/rate-limit";
import { sessionClient } from "@/lib/supabase/server";

export type ForumState = { ok?: boolean; error?: string; message?: string };

async function member() {
  const db = await sessionClient();
  if (!db)
    return { error: "The backend is not configured on this server yet." };
  const { data } = await db.auth.getUser();
  if (!data.user) return { error: "Sign in with your wallet to take part." };
  return { db, user: data.user };
}

/** Row-level security decides who may write. These actions only shape input and rate-limit it. */
export async function createThread(
  _prev: ForumState,
  form: FormData,
): Promise<ForumState> {
  const m = await member();
  if ("error" in m) return { error: m.error };
  const parsed = threadInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return {
      error:
        "Pick a category, give the thread a title of 3 to 160 characters and write a message.",
    };
  const l = FORUM_LIMITS.thread;
  if (!(await withinLimit("thread", m.user.id, l.windowSeconds, l.max)))
    return {
      error: "You have started enough threads for now. Try again in an hour.",
    };

  const { data, error } = await m.db
    .from("forum_threads")
    .insert({ ...parsed.data, author_id: m.user.id })
    .select("id")
    .single();
  if (error || !data)
    return {
      error:
        error?.code === "42501"
          ? "You cannot start a thread in that category."
          : "The thread could not be saved.",
    };
  revalidatePath("/forum");
  redirect(`/forum/${data.id}`);
}

export async function createPost(
  _prev: ForumState,
  form: FormData,
): Promise<ForumState> {
  const m = await member();
  if ("error" in m) return { error: m.error };
  const parsed = postInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: "Write a message of up to 20,000 characters." };
  const l = FORUM_LIMITS.post;
  if (!(await withinLimit("post", m.user.id, l.windowSeconds, l.max)))
    return { error: "You are posting too fast. Try again later." };

  const { error } = await m.db
    .from("forum_posts")
    .insert({ ...parsed.data, author_id: m.user.id });
  if (error)
    return {
      error:
        error.code === "42501"
          ? "This thread is locked or hidden, so it cannot take replies."
          : "The reply could not be saved.",
    };
  revalidatePath(`/forum/${parsed.data.thread_id}`);
  revalidatePath("/forum");
  return { ok: true, message: "Reply posted." };
}

export async function reportContent(
  _prev: ForumState,
  form: FormData,
): Promise<ForumState> {
  const m = await member();
  if ("error" in m) return { error: m.error };
  const raw = Object.fromEntries(
    [...form].filter(([, v]) => typeof v === "string" && v !== ""),
  );
  const parsed = reportInput.safeParse(raw);
  if (!parsed.success)
    return { error: "Say what is wrong in 5 to 1,000 characters." };
  const l = FORUM_LIMITS.report;
  if (!(await withinLimit("report", m.user.id, l.windowSeconds, l.max)))
    return { error: "You have sent enough reports for today." };

  const { error } = await m.db
    .from("forum_reports")
    .insert({ ...parsed.data, reporter_id: m.user.id });
  if (error)
    return {
      error:
        error.code === "23505"
          ? "You already reported this."
          : "The report could not be sent.",
    };
  return { ok: true, message: "Reported. A moderator will look at it." };
}

/** Moderators and admins only. Row-level security refuses anyone else; the audit log is written by the database. */
export async function moderate(form: FormData): Promise<void> {
  const m = await member();
  if ("error" in m) return;
  const parsed = moderationInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return;
  const { target, id, action } = parsed.data;
  const patch = moderationPatch(target, action);
  if (!patch) return;
  const table = target === "thread" ? "forum_threads" : "forum_posts";
  const result =
    patch === "delete"
      ? await m.db.from(table).delete().eq("id", id).select("id")
      : await m.db.from(table).update(patch).eq("id", id).select("id");
  if (result.error) return;
  revalidatePath("/forum");
  revalidatePath("/admin");
  if (target === "thread" && patch === "delete") redirect("/forum");
}

export async function closeReport(form: FormData): Promise<void> {
  const m = await member();
  if ("error" in m) return;
  const id = String(form.get("id") ?? "");
  const status = String(form.get("status") ?? "");
  if (
    !/^[0-9a-f-]{36}$/.test(id) ||
    !["actioned", "dismissed"].includes(status)
  )
    return;
  await m.db
    .from("forum_reports")
    .update({ status })
    .eq("id", id)
    .eq("status", "open");
  revalidatePath("/admin");
}
