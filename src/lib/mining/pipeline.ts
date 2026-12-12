import { createHash } from "node:crypto";

/** Proposed. Seconds after an epoch ends during which a commitment may be revealed. */
export const REVEAL_WINDOW_SECONDS = 7_200;
/** Proposed. Commitments one agent may post per epoch. */
export const MAX_COMMITS_PER_EPOCH = 5;
/** A random value only the agent knows until it reveals, so nobody can guess a commitment by trying solutions. */
export const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

const sha256 = (s: string) =>
  createHash("sha256").update(s, "utf8").digest("hex");

/** JSON with sorted keys and no insignificant whitespace. Throws on values with no stable form. */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new Error("Numbers must be finite.");
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(",")}]`;
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
    }
    default:
      throw new Error("Solution must be plain JSON.");
  }
}

export function solutionHash(solution: unknown): string {
  return sha256(canonicalJson(solution));
}

export function commitmentFor(p: {
  agentId: string;
  epoch: number;
  slug: string;
  solutionHash: string;
  nonce: string;
}): string {
  // JSON-encoded fields cannot be shifted across a separator.
  return sha256(
    canonicalJson([
      "ilbtc-commit-v1",
      p.agentId,
      p.epoch,
      p.slug,
      p.solutionHash,
      p.nonce,
    ]),
  );
}

export type Phase = "commit" | "reveal" | "closed";

/** What is allowed right now, judged by the clock and not by the epoch's status flag. */
export function phaseOf(
  e: { startsAt: string; endsAt: string },
  now: Date,
): Phase {
  const t = now.getTime();
  const start = Date.parse(e.startsAt);
  const end = Date.parse(e.endsAt);
  if (t < start) return "closed";
  if (t < end) return "commit";
  if (t < end + REVEAL_WINDOW_SECONDS * 1000) return "reveal";
  return "closed";
}

/** Lets anyone re-run the public validator and compare. Not a signature. */
export function reproducibleHash(p: {
  validator: string;
  slug: string;
  seed: string;
  solutionHash: string;
  valid: boolean;
  score: number;
}): string {
  return sha256(
    canonicalJson([
      "ilbtc-verify-v1",
      p.validator,
      p.slug,
      p.seed,
      p.solutionHash,
      p.valid,
      p.score,
    ]),
  );
}
