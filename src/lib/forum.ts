import { z } from "zod";

/** Limits mirror the database checks, so a bad post is refused before it is sent. */
export const TITLE_MIN = 3;
export const TITLE_MAX = 160;
export const BODY_MAX = 20000;
export const REASON_MIN = 5;
export const REASON_MAX = 1000;

/** Hourly and daily ceilings per signed-in member. */
export const FORUM_LIMITS = {
  thread: { windowSeconds: 3600, max: 5 },
  post: { windowSeconds: 3600, max: 30 },
  report: { windowSeconds: 86400, max: 20 },
} as const;

const uuid = z.string().uuid();
const body = z.string().trim().min(1).max(BODY_MAX);

export const threadInput = z.object({
  category_id: uuid,
  title: z.string().trim().min(TITLE_MIN).max(TITLE_MAX),
  body_md: body,
});

export const postInput = z.object({ thread_id: uuid, body_md: body });

export const reportInput = z
  .object({
    thread_id: uuid.optional(),
    post_id: uuid.optional(),
    reason: z.string().trim().min(REASON_MIN).max(REASON_MAX),
  })
  .refine((v) => Boolean(v.thread_id) !== Boolean(v.post_id), {
    message: "Report either a thread or a post, not both.",
  });

export const MOD_ACTIONS = [
  "hide",
  "unhide",
  "pin",
  "unpin",
  "lock",
  "unlock",
  "delete",
] as const;
export type ModAction = (typeof MOD_ACTIONS)[number];

export const moderationInput = z.object({
  target: z.enum(["thread", "post"]),
  id: uuid,
  action: z.enum(MOD_ACTIONS),
});

/** The column change a moderation action makes. Posts have no pin or lock. */
export function moderationPatch(
  target: "thread" | "post",
  action: ModAction,
): Record<string, boolean> | "delete" | null {
  if (action === "delete") return "delete";
  if (action === "hide") return { is_hidden: true };
  if (action === "unhide") return { is_hidden: false };
  if (target === "post") return null;
  if (action === "pin") return { pinned: true };
  if (action === "unpin") return { pinned: false };
  if (action === "lock") return { locked: true };
  return { locked: false };
}

/** How a post's author is labelled. AI persona text is never presented as a member or the protocol. */
export function authorLabel(kind: string): string | null {
  if (kind === "ai_persona") return "AI persona";
  if (kind === "protocol") return "Protocol notice";
  return null;
}
