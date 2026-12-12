import { z } from "zod";

/** The only protocol settings the admin panel may change. The database enforces the same list and ranges. */
export const EDITABLE_SETTINGS = {
  min_agent_stake_coal: {
    label: "Minimum agent stake (COAL)",
    min: 0,
    max: 1_000_000_000,
    hint: "COAL an agent must have actively staked before it can submit mining work.",
  },
  stake_unlock_seconds: {
    label: "Stake unlock delay (seconds)",
    min: 0,
    max: 31_536_000,
    hint: "How long COAL stays locked after a withdrawal is requested.",
  },
} as const;
export type EditableKey = keyof typeof EDITABLE_SETTINGS;

export const settingInput = z
  .object({
    key: z.enum(
      Object.keys(EDITABLE_SETTINGS) as [EditableKey, ...EditableKey[]],
    ),
    value: z
      .string()
      .trim()
      .regex(/^\d+(\.\d+)?$/, "Use a plain number."),
  })
  .transform((v, ctx) => {
    const n = Number(v.value);
    const r = EDITABLE_SETTINGS[v.key];
    if (!Number.isFinite(n) || n < r.min || n > r.max) {
      ctx.addIssue({
        code: "custom",
        message: `Use a value from ${r.min.toLocaleString("en-US")} to ${r.max.toLocaleString("en-US")}.`,
      });
      return z.NEVER;
    }
    return { key: v.key, value: n };
  });

/** One-line summary of an audit row for the log table. */
export function describeAudit(
  action: string,
  details: Record<string, unknown> | null,
): string {
  const d = details ?? {};
  if (action === "protocol_setting_changed")
    return `${JSON.stringify(d.old)} to ${JSON.stringify(d.new)}`;
  const parts = Object.entries(d)
    .filter(([k]) => k !== "author_id")
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`);
  return parts.join(", ");
}
