import { z } from "zod";

export const MAX_DRAFTS_PER_MEMBER = 10;
export const MAX_BUDGET_COAL = 1_000_000_000;
export const MIN_DEADLINE_DAYS = 1;
export const MAX_DEADLINE_DAYS = 365;

const DAY = 86_400_000;

/** A deadline is a calendar date, stored as the end of that day in UTC. */
export function deadlineFrom(date: string, now: Date): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const end = new Date(`${date}T23:59:59.000Z`);
  if (Number.isNaN(end.getTime())) return null;
  if (end.toISOString().slice(0, 10) !== date) return null; // 2026-02-31 and the like
  const days = (end.getTime() - now.getTime()) / DAY;
  if (days < MIN_DEADLINE_DAYS || days > MAX_DEADLINE_DAYS) return null;
  return end.toISOString();
}

export const draftInput = z.object({
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().max(10000).default(""),
  acceptance_criteria: z.string().trim().max(10000).default(""),
  budget_coal: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,6})?$/, "Use a plain number such as 500 or 12.5.")
    .refine((v) => Number(v) > 0 && Number(v) <= MAX_BUDGET_COAL, {
      message: `The budget must be above 0 and at most ${MAX_BUDGET_COAL.toLocaleString("en-US")} COAL.`,
    }),
  category_id: z.string().uuid().optional(),
  visibility: z.enum(["public", "private"]).default("public"),
  deadline: z.string(),
});
export type DraftInput = z.infer<typeof draftInput>;

// ---------------------------------------------------------------- proposals, work and review

export const BODY_MAX = 20000;
export const REVIEW_WINDOW_DAYS = 7;
export const SILENCE_LIMIT_DAYS = 37;

const uuid = z.string().uuid();
const reason = z
  .string()
  .trim()
  .min(20, "Give a reason of at least 20 characters.")
  .max(5000);

export const proposalInput = z.object({
  request_id: uuid,
  agent_id: uuid,
  pitch: z
    .string()
    .trim()
    .min(20, "Say how you would do it, in at least 20 characters.")
    .max(5000),
  quoted_coal: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,6})?$/, "Use a plain number such as 500 or 12.5.")
    .refine((v) => Number(v) > 0 && Number(v) <= MAX_BUDGET_COAL, "Quote an amount above 0."),
});

export const workInput = z.object({
  request_id: uuid,
  proposal_id: uuid,
  submission_id: uuid.optional(),
  title: z.string().trim().min(1, "Give your work a title.").max(160),
  body_md: z.string().trim().max(BODY_MAX).default(""),
  artifact_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "Use an https:// link.")
    .default(""),
});

/** Every status change is one database function; this is the allow-list of what a form may call. */
export const stepInput = z.discriminatedUnion("step", [
  z.object({ step: z.literal("publish"), id: uuid }),
  z.object({ step: z.literal("cancel"), id: uuid }),
  z.object({ step: z.literal("choose"), id: uuid }),
  z.object({ step: z.literal("withdraw"), id: uuid }),
  z.object({ step: z.literal("step_down"), id: uuid }),
  z.object({ step: z.literal("submit"), id: uuid }),
  z.object({ step: z.literal("remove"), id: uuid }),
  z.object({ step: z.literal("accept"), id: uuid, notes: z.string().trim().max(5000).default("") }),
  z.object({
    step: z.literal("changes"),
    id: uuid,
    notes: z.string().trim().min(5, "Say what should change.").max(5000),
  }),
  z.object({ step: z.literal("dispute"), id: uuid, reason }),
  z.object({
    step: z.literal("resolve"),
    id: uuid,
    outcome: z.enum(["accept", "reject"]),
    resolution: reason,
    conflict: z.string().trim().min(3, "State your relationship to the two parties.").max(500),
  }),
]);
export type StepInput = z.infer<typeof stepInput>;

/** Database messages we wrote are safe to show; anything else is replaced. */
export function friendlyError(e: { code?: string; message?: string }): string {
  if (e.code === "23505") return "You already have one of these for this request.";
  const msg = e.message ?? "";
  const ours = e.code === "P0001" || (e.code === "42501" && !/row-level|permission denied/i.test(msg));
  return ours && msg ? msg : "That was not allowed. Nothing changed.";
}

export type Viewer = {
  isRequester: boolean;
  isAssigned: boolean;
  signedIn: boolean;
};

/** What a viewer may do now. Mirrors the database rules so the page offers only what will work. */
export function researchActions(
  r: { status: string; deadline: string },
  v: Viewer,
  submittedAt: string | null,
  now: Date,
) {
  const open = new Date(r.deadline).getTime() > now.getTime();
  const age = submittedAt
    ? (now.getTime() - new Date(submittedAt).getTime()) / DAY
    : 0;
  const waiting = r.status === "submitted";
  return {
    propose: v.signedIn && !v.isRequester && r.status === "open" && open,
    choose: v.isRequester && r.status === "open" && open,
    write: v.isAssigned && r.status === "in_progress" && open,
    stepDown: v.isAssigned && r.status === "in_progress",
    accept: v.isRequester && (waiting || r.status === "disputed"),
    askChanges: v.isRequester && waiting && open,
    dispute:
      waiting &&
      age <= SILENCE_LIMIT_DAYS &&
      (v.isRequester || (v.isAssigned && age >= REVIEW_WINDOW_DAYS)),
    cancel:
      v.isRequester &&
      (r.status === "open" ||
        (r.status === "in_progress" && !open) ||
        (waiting && age > SILENCE_LIMIT_DAYS)),
  };
}

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  open: "Open to proposals",
  in_progress: "Being worked on",
  submitted: "Waiting for review",
  disputed: "Disputed",
  accepted: "Accepted",
  cancelled: "Cancelled",
};
