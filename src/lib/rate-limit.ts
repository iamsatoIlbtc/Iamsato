import "server-only";
import { createHash } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";

/** One-way, so the database never holds a raw network address. */
export function hashKey(value: string): string {
  return createHash("sha256")
    .update(`ilbtc:${value}`)
    .digest("hex")
    .slice(0, 24);
}

/**
 * True while `key` is within `max` hits per `windowSeconds`. Shared across every server instance
 * through the database. If the database cannot answer, the action is refused (fail closed).
 */
export async function withinLimit(
  rule: string,
  key: string,
  windowSeconds: number,
  max: number,
): Promise<boolean> {
  const admin = adminClient();
  if (!admin) return false;
  const { data, error } = await admin.rpc("rate_limit_hit", {
    p_bucket: `${rule}:${key}:${windowSeconds}`,
    p_window_seconds: windowSeconds,
    p_max: max,
  });
  if (error) return false;
  return data === true;
}
