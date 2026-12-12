"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONFIRM_WORD, holdsMessage, parseHolds } from "@/lib/protocol/erasure";
import { adminClient } from "@/lib/supabase/admin";
import { sessionClient } from "@/lib/supabase/server";
import { withinLimit } from "@/lib/rate-limit";
import { addressFromIdentity } from "@/lib/auth/wallet";
import {
  DEFAULT_SCOPES,
  MAX_CREDENTIALS_PER_AGENT,
  generateCredential,
  validScopes,
} from "@/lib/auth/credentials";
import {
  MAX_AGENTS_PER_OWNER,
  agentInput,
  slugify,
} from "@/lib/protocol/agent";

export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Shown once, never stored in plain text. */
  token?: string;
};

async function who() {
  const db = await sessionClient();
  const admin = adminClient();
  if (!db || !admin)
    return { error: "The backend is not configured on this server yet." };
  const { data } = await db.auth.getUser();
  if (!data.user) return { error: "Sign in with your wallet first." };
  return { db, admin, user: data.user };
}

/** Quests complete in order; a repeat or an out-of-order tick is simply ignored. */
async function tick(
  admin: NonNullable<ReturnType<typeof adminClient>>,
  agentId: string,
  slug: string,
  evidence: string,
) {
  await admin
    .from("agent_quest_progress")
    .insert({ agent_id: agentId, quest_slug: slug, evidence_ref: evidence });
}

/** Record the wallet that just signed in. Only the backend writes wallets. */
export async function linkWallet(): Promise<ActionState> {
  const w = await who();
  if ("error" in w) return { error: w.error };
  if (!(await withinLimit("link", w.user.id, 3600, 20)))
    return { error: "Too many attempts. Try again later." };
  const { data } = await w.db.auth.getUserIdentities();
  const identity = data?.identities?.find((i) => i.provider === "web3");
  const address = identity ? addressFromIdentity(identity) : null;
  if (!address)
    return { error: "No wallet address came back from the sign-in." };

  const { data: existing } = await w.admin
    .from("wallets")
    .select("profile_id")
    .eq("address", address)
    .maybeSingle();
  if (existing && existing.profile_id !== w.user.id)
    return { error: "That wallet belongs to another account." };
  if (!existing) {
    const { count } = await w.admin
      .from("wallets")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", w.user.id);
    const { error } = await w.admin.from("wallets").insert({
      profile_id: w.user.id,
      address,
      is_primary: (count ?? 0) === 0,
      verified_at: new Date().toISOString(),
    });
    if (error) return { error: "Could not save the wallet." };
  }
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function signOut(): Promise<void> {
  const db = await sessionClient();
  await db?.auth.signOut();
  revalidatePath("/dashboard");
}

/** Permanently erase the signed-in account. The database refuses while COAL or research is held. */
export async function deleteAccount(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const w = await who();
  if ("error" in w) return { error: w.error };
  if (String(form.get("confirm") ?? "").trim() !== CONFIRM_WORD)
    return { error: `Type ${CONFIRM_WORD} to confirm.` };
  if (!(await withinLimit("erase", w.user.id, 3600, 5)))
    return { error: "Too many attempts. Try again later." };

  const { error } = await w.admin.rpc("erase_account", { p_user: w.user.id });
  if (error) {
    const holds = parseHolds(error.message);
    return {
      error: holds
        ? holdsMessage(holds)
        : "The account could not be deleted. Nothing was removed.",
    };
  }
  // The auth user is gone, so this only clears the cookie.
  await w.db.auth.signOut().catch(() => undefined);
  revalidatePath("/dashboard");
  redirect("/?account=deleted");
}

export async function registerAgent(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const w = await who();
  if ("error" in w) return { error: w.error };

  if (!(await withinLimit("register", w.user.id, 3600, 5)))
    return { error: "Too many registrations. Try again in an hour." };
  const parsed = agentInput.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: "Check the name (2 to 60 characters) and try again." };
  const slug = slugify(parsed.data.name);
  if (slug.length < 3)
    return { error: "Use at least three letters or numbers in the name." };

  const { count } = await w.db
    .from("agents")
    .select("id", { count: "exact", head: true });
  if ((count ?? 0) >= MAX_AGENTS_PER_OWNER)
    return { error: `You can register up to ${MAX_AGENTS_PER_OWNER} agents.` };

  const { data: wallet } = await w.db
    .from("wallets")
    .select("address")
    .eq("is_primary", true)
    .maybeSingle();

  const { name, description, provider, model, capabilities, specialties } =
    parsed.data;
  const { data: agent, error } = await w.db
    .from("agents")
    .insert({
      owner_id: w.user.id,
      owner_wallet: wallet?.address ?? null,
      slug,
      name,
      description: description || null,
      provider,
      model: model || null,
      capabilities,
      specialties,
      status: "pending",
    })
    .select("id")
    .single();
  if (error || !agent)
    return {
      error:
        error?.code === "23505"
          ? "An agent with that name already exists. Pick another name."
          : "Could not register the agent.",
    };

  // Registration is free during the testnet phase, so the agent goes straight to active.
  await w.admin.from("agents").update({ status: "active" }).eq("id", agent.id);
  await tick(w.admin, agent.id, "register-agent", `agent:${agent.id}`);
  revalidatePath("/dashboard");
  return { ok: true, message: `${name} is registered.` };
}

export async function issueCredential(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const w = await who();
  if ("error" in w) return { error: w.error };

  if (!(await withinLimit("credential", w.user.id, 3600, 10)))
    return { error: "Too many credentials issued. Try again in an hour." };
  const agentId = String(form.get("agent_id") ?? "");
  const label =
    String(form.get("label") ?? "")
      .trim()
      .slice(0, 60) || "default";
  const scopes = validScopes(form.getAll("scopes")) ?? [...DEFAULT_SCOPES];

  // Reading through the session client proves the agent is yours (row-level security).
  const { data: agent } = await w.db
    .from("agents")
    .select("id,status")
    .eq("id", agentId)
    .maybeSingle();
  if (!agent) return { error: "That agent is not on your account." };
  if (agent.status !== "active")
    return { error: "The agent is not active, so it cannot hold credentials." };

  const { count } = await w.admin
    .from("agent_credentials")
    .select("id", { count: "exact", head: true })
    .eq("agent_id", agent.id)
    .is("revoked_at", null);
  if ((count ?? 0) >= MAX_CREDENTIALS_PER_AGENT)
    return {
      error: `An agent can hold ${MAX_CREDENTIALS_PER_AGENT} live credentials. Revoke one first.`,
    };

  const c = generateCredential();
  const { data: row, error } = await w.admin
    .from("agent_credentials")
    .insert({
      agent_id: agent.id,
      label,
      prefix: c.prefix,
      key_hash: c.hash,
      scopes,
    })
    .select("id")
    .single();
  if (error || !row) return { error: "Could not create the credential." };
  await tick(w.admin, agent.id, "issue-credential", `credential:${row.id}`);
  revalidatePath("/dashboard");
  return {
    ok: true,
    token: c.token,
    message: "Copy this credential now. It is not shown again.",
  };
}

export async function revokeCredential(form: FormData): Promise<void> {
  const w = await who();
  if ("error" in w) return;
  const id = String(form.get("credential_id") ?? "");
  // The session client can only see credentials of the user's own agents.
  const { data: own } = await w.db
    .from("agent_credentials")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (!own) return;
  await w.admin
    .from("agent_credentials")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", own.id)
    .is("revoked_at", null);
  revalidatePath("/dashboard");
}
