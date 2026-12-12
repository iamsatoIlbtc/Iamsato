/**
 * Intelligence Difficulty Adjustment (IDA). PROPOSED, experimental, testnet only.
 *
 * It moves a per-family difficulty number D for FUTURE challenge versions. It never touches
 * emission: this module has no access to rewards, and a test keeps it that way. More agents
 * compete for the same epoch budget; they do not enlarge it.
 *
 * Difficulty is plain floating point on purpose. It is a tuning knob, not money.
 */

/** What the controller sees about one finalized epoch of one challenge family. */
export type EpochObservation = {
  /** Unique, qualifying solutions after duplicate removal. */
  qualifying: number;
  /** Submissions attempted (including duplicates and failures). */
  attempts: number;
  /** Distinct agents that attempted. */
  agents: number;
  /** Verifier or platform was down: the epoch says nothing about participation. */
  outage?: boolean;
  /** Verifier queue was too long to finalize on time. */
  backlog?: boolean;
  /** An operator or detector flagged the epoch as manipulated. */
  suspectedManipulation?: boolean;
};

export const IDA = {
  /** Unique qualifying solutions wanted per hourly epoch. */
  target: 10,
  /** Finalized comparable epochs observed per adjustment. */
  window: 24,
  /** Usable epochs required in the window, else freeze. */
  minSamples: 12,
  /** Largest step per adjustment: sqrt(ratio) clamped to this range (-20% / +25%). */
  minMultiplier: 0.8,
  maxMultiplier: 1.25,
  /** Ignore moves smaller than this; stops chatter around the target. */
  deadband: 0.05,
  /** Share trimmed from each end when averaging counts. */
  trim: 0.1,
  /** Zero qualifying epochs only lower D with this much real, failed effort. */
  zeroEvidenceAttempts: 5,
  zeroEvidenceAgents: 3,
  dMin: 1,
  dMax: 1000,
} as const;

export type Verdict =
  | "raise"
  | "lower"
  | "hold"
  | "freeze-insufficient-samples"
  | "freeze-manipulation"
  | "freeze-no-evidence";

export type Adjustment = {
  next: number;
  verdict: Verdict;
  multiplier: number;
  observed: number | null;
  samples: number;
};

const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export function trimmedMean(
  values: readonly number[],
  trim: number = IDA.trim,
): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * trim);
  const kept = sorted.slice(cut, sorted.length - cut);
  return kept.reduce((s, v) => s + v, 0) / kept.length;
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * One adjustment from the latest finalized epochs (oldest first). Only the last `window` count.
 * Outage and backlog epochs are dropped from the sample. Any manipulation flag freezes D.
 */
export function adjust(
  current: number,
  history: readonly EpochObservation[],
): Adjustment {
  const frozen = (verdict: Verdict, samples: number): Adjustment => ({
    next: round6(clamp(current, IDA.dMin, IDA.dMax)),
    verdict,
    multiplier: 1,
    observed: null,
    samples,
  });

  const recent = history.slice(-IDA.window);
  if (recent.some((e) => e.suspectedManipulation))
    return frozen("freeze-manipulation", 0);

  const usable = recent.filter((e) => !e.outage && !e.backlog);
  if (usable.length < IDA.minSamples)
    return frozen("freeze-insufficient-samples", usable.length);

  const observed = trimmedMean(usable.map((e) => e.qualifying));

  if (observed === 0) {
    const real =
      median(usable.map((e) => e.attempts)) >= IDA.zeroEvidenceAttempts &&
      median(usable.map((e) => e.agents)) >= IDA.zeroEvidenceAgents;
    if (!real)
      return { ...frozen("freeze-no-evidence", usable.length), observed };
  }

  let multiplier = clamp(
    Math.sqrt(observed / IDA.target),
    IDA.minMultiplier,
    IDA.maxMultiplier,
  );
  if (Math.abs(multiplier - 1) < IDA.deadband) multiplier = 1;

  const next = round6(clamp(current * multiplier, IDA.dMin, IDA.dMax));
  const verdict: Verdict =
    next > current ? "raise" : next < current ? "lower" : "hold";
  return { next, verdict, multiplier, observed, samples: usable.length };
}
