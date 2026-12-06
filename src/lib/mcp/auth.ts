import type { Scope } from "@/lib/auth/credentials";

/** `Authorization: Bearer ilb_…` → the token, or null. Case-insensitive scheme, one space. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const m = /^Bearer ([^\s]+)$/i.exec(header.trim());
  if (!m) return null;
  const token = m[1];
  // Shape check only (ilb_ + 8 hex + _ + base64url). The hash lookup is the real test.
  return /^ilb_[0-9a-f]{8}_[A-Za-z0-9_-]{20,100}$/.test(token) ? token : null;
}

export type CredentialRow = {
  id: string;
  agent_id: string;
  scopes: string[];
  rate_limit_per_minute: number;
  expires_at: string | null;
  revoked_at: string | null;
};

export type AgentRow = {
  id: string;
  slug: string;
  status: string;
  owner_wallet: string | null;
};

/** Why a looked-up credential cannot be used, or null when it can. Messages stay generic. */
export function credentialProblem(
  cred: CredentialRow,
  agent: AgentRow | null,
  now: Date = new Date(),
): string | null {
  if (cred.revoked_at) return "This credential has been revoked.";
  if (cred.expires_at && new Date(cred.expires_at) <= now)
    return "This credential has expired.";
  if (!agent || agent.status !== "active")
    return "The agent for this credential is not active.";
  return null;
}

export function hasScope(scopes: readonly string[], need: Scope): boolean {
  return scopes.includes(need);
}
