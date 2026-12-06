import { hashSecret } from "@/lib/auth/credentials";
import { adminClient } from "@/lib/supabase/admin";
import { hashKey, withinLimit } from "@/lib/rate-limit";
import { bearerToken, credentialProblem } from "@/lib/mcp/auth";
import { dbDeps } from "@/lib/mcp/data";
import { ERR, rpcError } from "@/lib/mcp/jsonrpc";
import { handleMessage, type AuthResult } from "@/lib/mcp/server";

export const maxDuration = 30;

const MAX_BODY = 64 * 1024;
const NO_STORE = { "Cache-Control": "no-store" };

function who(req: Request) {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "unknown";
}

const fail = (
  status: number,
  code: number,
  message: string,
  extra?: HeadersInit,
) =>
  Response.json(rpcError(null, code, message), {
    status,
    headers: { ...NO_STORE, ...extra },
  });

export async function POST(req: Request) {
  const admin = adminClient();
  if (!admin)
    return fail(
      503,
      ERR.internal,
      "The backend is not configured on this server.",
    );

  const raw = await req.text();
  if (raw.length > MAX_BODY)
    return fail(413, ERR.invalidRequest, "Request too large.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, ERR.parse, "Body is not valid JSON.");
  }

  const authenticate = async (): Promise<AuthResult> => {
    const token = bearerToken(req.headers.get("authorization"));
    if (!token)
      return {
        ok: false,
        status: 401,
        message: "Send your credential as Authorization: Bearer ilb_…",
      };

    // Cheap guard first, so guessing tokens cannot hammer the database.
    if (!(await withinLimit("mcp-ip", hashKey(who(req)), 60, 120)))
      return {
        ok: false,
        status: 429,
        message: "Too many requests. Slow down.",
      };

    const { data: cred } = await admin
      .from("agent_credentials")
      .select(
        "id, agent_id, scopes, rate_limit_per_minute, expires_at, revoked_at",
      )
      .eq("key_hash", hashSecret(token))
      .maybeSingle();
    if (!cred)
      return { ok: false, status: 401, message: "Credential not recognised." };

    const { data: agent } = await admin
      .from("agents")
      .select("id, slug, status, owner_wallet")
      .eq("id", cred.agent_id)
      .maybeSingle();
    const problem = credentialProblem(cred, agent);
    if (problem || !agent)
      return {
        ok: false,
        status: 401,
        message: problem ?? "Credential not usable.",
      };

    if (!(await withinLimit("mcp", cred.id, 60, cred.rate_limit_per_minute)))
      return {
        ok: false,
        status: 429,
        message: `Rate limit reached (${cred.rate_limit_per_minute} per minute for this credential).`,
      };

    await admin
      .from("agent_credentials")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", cred.id);

    return {
      ok: true,
      caller: {
        agentId: agent.id,
        slug: agent.slug,
        ownerWallet: agent.owner_wallet,
        scopes: cred.scopes,
      },
    };
  };

  const reply = await handleMessage(body, {
    deps: dbDeps(admin),
    authenticate,
    async onToolOk(caller, tool) {
      // The first authenticated read completes the quest. Repeats and out-of-order ticks are
      // rejected by the database and simply ignored here.
      await admin.from("agent_quest_progress").insert({
        agent_id: caller.agentId,
        quest_slug: "first-mcp-read",
        evidence_ref: `mcp:${tool}`,
      });
    },
  });

  if (reply.body === null)
    return new Response(null, { status: reply.status, headers: NO_STORE });
  return Response.json(reply.body, {
    status: reply.status,
    headers: {
      ...NO_STORE,
      ...(reply.challenge
        ? { "WWW-Authenticate": 'Bearer realm="ilbtc"' }
        : {}),
    },
  });
}

/** This server does not offer a standalone event stream. */
export function GET() {
  return new Response("Use POST with a JSON-RPC message.", {
    status: 405,
    headers: { Allow: "POST", ...NO_STORE },
  });
}
