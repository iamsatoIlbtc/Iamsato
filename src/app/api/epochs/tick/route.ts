import { randomBytes, timingSafeEqual } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { epochAt, parseGenesis, planTick } from "@/lib/protocol/epochs";

export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };
const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: NO_STORE });

/** Bearer CRON_SECRET, compared in constant time. Vercel schedules send it automatically. */
function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function tick(req: Request) {
  if (!authorised(req)) return reply(401, { error: "Not authorised." });
  const admin = adminClient();
  if (!admin) return reply(503, { error: "The backend is not configured." });

  const { data: setting, error: se } = await admin
    .from("protocol_settings")
    .select("value")
    .eq("key", "epoch_genesis_at")
    .maybeSingle();
  if (se) return reply(500, { error: "Could not read settings." });
  const genesis = parseGenesis(setting?.value);
  if (!genesis)
    return reply(200, {
      enabled: false,
      message: "The epoch engine is off. Set epoch_genesis_at to turn it on.",
    });

  const [openRes, poolRes] = await Promise.all([
    admin
      .from("mining_epochs")
      .select("epoch_number, ends_at")
      .eq("status", "open"),
    admin
      .from("challenges")
      .select("id, slug, challenge_versions(id, version, published_at)")
      .eq("status", "published")
      .eq("level", 1),
  ]);
  if (openRes.error || poolRes.error)
    return reply(500, { error: "Could not read epochs or challenges." });

  // Only challenges with a published version can be assigned.
  const pool = new Map<string, { challengeId: string; versionId: string }>();
  for (const c of poolRes.data ?? []) {
    const v = (c.challenge_versions ?? [])
      .filter((x) => x.published_at)
      .sort((a, b) => b.version - a.version)[0];
    if (v) pool.set(c.slug, { challengeId: c.id, versionId: v.id });
  }

  const now = new Date();
  const current = epochAt(genesis, now);
  const { data: existing } = await admin
    .from("mining_epochs")
    .select("epoch_number")
    .eq("epoch_number", current ?? -1)
    .maybeSingle();

  const plan = planTick({
    now,
    genesis,
    open: (openRes.data ?? []).map((e) => ({
      epoch_number: Number(e.epoch_number),
      ends_at: e.ends_at,
    })),
    currentExists: () => existing !== null,
    pool: [...pool.keys()],
  });

  if (plan.close.length) {
    const { error } = await admin
      .from("mining_epochs")
      .update({ status: "closed" })
      .in("epoch_number", plan.close)
      .eq("status", "open");
    if (error) return reply(500, { error: "Could not close epochs." });
  }

  let opened: number | null = null;
  if (plan.open) {
    const assigned = plan.open.challenge_slug
      ? pool.get(plan.open.challenge_slug)
      : null;
    const { data, error } = await admin
      .from("mining_epochs")
      .upsert(
        {
          epoch_number: plan.open.epoch_number,
          starts_at: plan.open.starts_at,
          ends_at: plan.open.ends_at,
          status: plan.open.status,
          challenge_id: assigned?.challengeId ?? null,
          challenge_version_id: assigned?.versionId ?? null,
          reward_cap: plan.open.reward_cap,
          seed:
            plan.open.status === "open"
              ? randomBytes(32).toString("hex")
              : null,
        },
        { onConflict: "epoch_number", ignoreDuplicates: true },
      )
      .select("epoch_number");
    if (error) return reply(500, { error: "Could not open the epoch." });
    opened = data?.[0] ? Number(data[0].epoch_number) : null;
  }

  return reply(200, {
    enabled: true,
    closed: plan.close,
    opened,
    status: plan.open?.status ?? null,
    challenge: plan.open?.challenge_slug ?? null,
  });
}

export const GET = tick;
export const POST = tick;
