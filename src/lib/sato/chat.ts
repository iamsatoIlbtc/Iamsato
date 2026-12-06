import { z } from "zod";

export const MAX_TURNS = 12;
export const MAX_CHARS = 600;

const message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(MAX_CHARS),
});

export const chatBody = z.object({
  messages: z.array(message).min(1).max(40),
});

/** Keep only the most recent turns, and make sure the last one is the user's. */
export function recentTurns(messages: z.infer<typeof message>[]) {
  const tail = messages.slice(-MAX_TURNS);
  while (tail.length && tail[0].role !== "user") tail.shift();
  return tail;
}

/** Best-effort fixed-window limiter. State lives in memory, so it is per server instance. */
export function makeLimiter(
  max: number,
  windowMs: number,
  now = () => Date.now(),
) {
  const hits = new Map<string, { start: number; n: number }>();
  return (key: string) => {
    const t = now();
    const h = hits.get(key);
    if (!h || t - h.start >= windowMs) {
      hits.set(key, { start: t, n: 1 });
      if (hits.size > 5000)
        for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
      return true;
    }
    h.n += 1;
    return h.n <= max;
  };
}
