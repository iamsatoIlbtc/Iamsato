import { schedule, formatUnits, UNIT } from "@/lib/protocol/emission";

/** Static SVG bar chart of the proposed per-epoch maximum reward by era. Computed, not measured. */
export function EmissionChart({ eras = 8 }: { eras?: number }) {
  const rows = schedule(eras);
  const W = 720;
  const H = 280;
  const pad = { l: 56, r: 16, t: 16, b: 40 };
  const max = Number(rows[0].perEpoch / (UNIT / 1_000_000n)) / 1_000_000;
  const bw = (W - pad.l - pad.r) / rows.length;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const summary = rows
    .map((r) => `Era ${r.era}: ${formatUnits(r.perEpoch, 4)} ILBTC per epoch`)
    .join("; ");
  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`Proposed maximum reward per epoch by era. ${summary}`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--bronze)"
              strokeWidth="1"
            />
            <text
              x={pad.l - 8}
              y={y(t) + 4}
              textAnchor="end"
              fontFamily="var(--font-mono)"
              fontSize="11"
              fill="var(--ink-muted)"
            >
              {t.toFixed(0)}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const v = Number(r.perEpoch / (UNIT / 1_000_000n)) / 1_000_000;
          const x = pad.l + i * bw + 6;
          return (
            <g key={r.era}>
              <rect
                x={x}
                y={y(v)}
                width={bw - 12}
                height={H - pad.b - y(v)}
                fill="var(--red)"
              />
              <text
                x={x + (bw - 12) / 2}
                y={H - pad.b + 16}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize="11"
                fill="var(--ink)"
              >
                ERA {r.era}
              </text>
              <text
                x={x + (bw - 12) / 2}
                y={y(v) - 6}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize="11"
                fill="var(--ink)"
              >
                {v.toFixed(v >= 10 ? 1 : 2)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="caption muted">
        ILBTC per epoch, maximum. Proposed schedule; halves every 35,040 epochs.
        A ceiling, not a record of issuance.
      </figcaption>
    </figure>
  );
}
