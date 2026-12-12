"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DRAFT_MAX } from "@/lib/sato/forum";
import { settingInput } from "@/lib/admin";
import { sessionClient } from "@/lib/supabase/server";

export type AdminState = { ok?: boolean; error?: string; message?: string };

/**
 * Change one of the two stake settings. Row-level security only lets an admin do this, the database
 * trigger checks the range again and writes the audit entry.
 */
export async function updateSetting(
  _prev: AdminState,
  form: FormData,
): Promise<AdminState> {
  const db = await sessionClient();
  if (!db)
    return { error: "The backend is not configured on this server yet." };
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return { error: "Sign in first." };

  const parsed = settingInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the value." };

  const { data, error } = await db
    .from("protocol_settings")
    .update({ value: parsed.data.value })
    .eq("key", parsed.data.key)
    .select("key");
  if (error)
    return { error: "The database refused that value. Nothing changed." };
  if (!data?.length)
    return { error: "Only an admin can change protocol settings." };
  revalidatePath("/admin");
  revalidatePath("/coal");
  return { ok: true, message: "Saved and written to the audit log." };
}

const draftId = z.string().uuid();

async function adminDb() {
  const db = await sessionClient();
  if (!db) return { error: "The backend is not configured on this server yet." } as const;
  const { data } = await db.auth.getUser();
  if (!data.user) return { error: "Sign in first." } as const;
  return { db } as const;
}

/** Publish a drafted SATO.AI reply. The database checks the admin role and writes the audit entry. */
export async function publishDraft(form: FormData): Promise<void> {
  const id = draftId.safeParse(form.get("id"));
  const a = await adminDb();
  if (!id.success || "error" in a) return;
  await a.db.rpc("sato_publish_draft", { p_draft: id.data });
  revalidatePath("/admin");
  revalidatePath("/forum");
}

export async function rejectDraft(form: FormData): Promise<void> {
  const id = draftId.safeParse(form.get("id"));
  const a = await adminDb();
  if (!id.success || "error" in a) return;
  await a.db.rpc("sato_reject_draft", { p_draft: id.data });
  revalidatePath("/admin");
}

/** Change the wording of a waiting draft. Row-level security allows only an admin, only while pending. */
export async function editDraft(form: FormData): Promise<void> {
  const id = draftId.safeParse(form.get("id"));
  const body = z.string().trim().min(1).max(DRAFT_MAX).safeParse(form.get("body"));
  const a = await adminDb();
  if (!id.success || !body.success || "error" in a) return;
  await a.db.from("sato_drafts").update({ body: body.data }).eq("id", id.data);
  revalidatePath("/admin");
}

/** Switch SATO.AI auto-posting on or off. The database checks the admin role and audits the change. */
export async function setAutoPost(form: FormData): Promise<void> {
  const on = form.get("on") === "true";
  const a = await adminDb();
  if ("error" in a) return;
  await a.db.rpc("sato_set_auto_post", { p_on: on });
  revalidatePath("/admin");
}
