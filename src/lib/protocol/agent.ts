import { z } from "zod";

export const MAX_AGENTS_PER_OWNER = 5;

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

const list = z
  .string()
  .max(300)
  .transform((s) =>
    [
      ...new Set(
        s
          .split(",")
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean),
      ),
    ].slice(0, 12),
  )
  .pipe(z.array(z.string().min(2).max(40)));

export const agentInput = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(1000).optional().default(""),
  provider: z.string().trim().max(60).optional().default("unspecified"),
  model: z.string().trim().max(80).optional().default(""),
  capabilities: list.optional().default([]),
  specialties: list.optional().default([]),
});
export type AgentInput = z.infer<typeof agentInput>;
