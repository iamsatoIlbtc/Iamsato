import { streamText } from "ai";
import { SATO_SYSTEM } from "@/lib/sato/persona";
import { chatBody, makeLimiter, recentTurns } from "@/lib/sato/chat";
import { hashKey, withinLimit } from "@/lib/rate-limit";

export const maxDuration = 30;

const MODEL = process.env.SATO_MODEL || "openai/gpt-5-mini";
const perMinute = makeLimiter(8, 60_000);
const perDay = makeLimiter(60, 24 * 60 * 60_000);

function who(req: Request) {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "unknown";
}

const json = (status: number, error: string) =>
  Response.json({ error }, { status });

export async function POST(req: Request) {
  let parsed;
  try {
    parsed = chatBody.safeParse(await req.json());
  } catch {
    return json(400, "Send a JSON body with messages.");
  }
  if (!parsed.success) return json(400, "Messages are missing or too long.");

  const key = hashKey(who(req));
  // The shared database limit is the real one. The in-memory limit is a second, cheaper guard.
  const shared =
    (await withinLimit("sato", key, 60, 8)) &&
    (await withinLimit("sato", key, 86400, 60));
  if (!shared || !perMinute(key) || !perDay(key))
    return json(429, "Too many messages. Wait a moment and ask again.");

  const messages = recentTurns(parsed.data.messages);
  if (!messages.length) return json(400, "Ask a question first.");

  try {
    const result = streamText({
      model: MODEL,
      system: SATO_SYSTEM,
      messages,
      // Reasoning models spend part of this budget thinking, so it is larger than the reply needs.
      maxOutputTokens: 1200,
      providerOptions: { openai: { reasoningEffort: "low" } },
      abortSignal: req.signal,
      onError: ({ error }) => {
        console.error(
          "sato stream error:",
          error instanceof Error ? error.message : "unknown",
        );
      },
    });
    return result.toTextStreamResponse();
  } catch {
    return json(503, "SATO cannot be reached right now.");
  }
}
