"use server";

import { revalidatePath } from "next/cache";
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
