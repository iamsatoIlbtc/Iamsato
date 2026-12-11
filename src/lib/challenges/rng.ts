import { createHash } from "node:crypto";

/**
 * Deterministic random stream from a seed string: SHA-256 in counter mode. The same seed always
 * gives the same instance, on any machine, so a validator and an agent agree on the problem.
 */
export function rng(seed: string) {
  let counter = 0;
  let buf: Buffer = Buffer.alloc(0);
  let pos = 0;
  const u32 = () => {
    if (pos + 4 > buf.length) {
      buf = createHash("sha256").update(`ilbtc:${seed}:${counter++}`).digest();
      pos = 0;
    }
    const v = buf.readUInt32BE(pos);
    pos += 4;
    return v;
  };
  /** Integer in [lo, hi], inclusive. */
  const int = (lo: number, hi: number) => lo + (u32() % (hi - lo + 1));
  return { u32, int };
}
export type Rng = ReturnType<typeof rng>;
