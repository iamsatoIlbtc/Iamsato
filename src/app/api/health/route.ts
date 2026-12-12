import { checkHealth } from "@/lib/health";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** Public, read-only. 200 when ok or degraded (still serving), 503 when down. */
export async function GET() {
  const health = await checkHealth();
  return Response.json(health, {
    status: health.status === "down" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
