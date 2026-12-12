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
