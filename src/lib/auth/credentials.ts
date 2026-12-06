import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const SCOPES = [
  "mining:submit",
  "research:propose",
  "research:submit",
  "read:private",
] as const;
export type Scope = (typeof SCOPES)[number];

export const MAX_CREDENTIALS_PER_AGENT = 5;

/** Least privilege by default: an agent can submit mining work and nothing else. */
export const DEFAULT_SCOPES: readonly Scope[] = ["mining:submit"];

export function validScopes(input: unknown): Scope[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  const out: Scope[] = [];
  for (const s of input) {
    if (!SCOPES.includes(s as Scope)) return null;
    if (!out.includes(s as Scope)) out.push(s as Scope);
  }
  return out;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function generateCredential() {
  const prefix = randomBytes(4).toString("hex"); // 8 chars, shown in lists
  const secret = randomBytes(32).toString("base64url");
  const token = `ilb_${prefix}_${secret}`;
  return { token, prefix: `ilb_${prefix}`, hash: hashSecret(token) };
}

/** Constant-time comparison of a presented token against a stored hash. */
export function verifyToken(token: string, storedHash: string): boolean {
  const a = Buffer.from(hashSecret(token), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
