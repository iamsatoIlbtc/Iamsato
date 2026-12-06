/**
 * A pressure-gauge dial. Pure SVG, no state, so it renders on the server too.
 * `value` runs 0..1. Pass `readout` to show text under the hub instead of a percentage.
 */
export function Gauge({
  value,
  label,
  readout,
  redline = 0.8,
}: {
  value: number;
  label: string;
  readout?: string;
  /** Where the red zone starts, 0..1. */
  redline?: number;
}) {
  const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  const cx = 100;
  const cy = 100;
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const a = Math.PI - (i * Math.PI) / 10;
    const major = i % 5 === 0;
    const r1 = major ? 60 : 66;
    return {
      i,
      x1: cx + Math.cos(a) * r1,
      y1: cy - Math.sin(a) * r1,
      x2: cx + Math.cos(a) * 74,
      y2: cy - Math.sin(a) * 74,
      major,
    };
  });
  const arc = "M 22 100 A 78 78 0 0 1 178 100";
  const text = readout ?? `${Math.round(v * 100)}%`;
  return (
    <figure className="gauge">
      <svg
        viewBox="0 0 200 128"
        role="img"
        aria-label={`${label}: ${text}`}
        focusable="false"
      >
        <path d={arc} className="gauge__track" pathLength={100} />
        <path
          d={arc}
          className="gauge__zone"
          pathLength={100}
          strokeDasharray={`${(1 - redline) * 100} 100`}
          strokeDashoffset={-redline * 100}
        />
        <path
          d={arc}
          className="gauge__fill"
          pathLength={100}
          strokeDasharray={`${v * 100} 100`}
        />
        {ticks.map((t) => (
          <line
            key={t.i}
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            className={
              t.major ? "gauge__tick gauge__tick--major" : "gauge__tick"
            }
          />
        ))}
        <g
          className="gauge__needle"
          style={{ transform: `rotate(${-90 + 180 * v}deg)` }}
        >
          <line x1={cx} y1={cy + 8} x2={cx} y2={cy - 66} />
        </g>
        <circle cx={cx} cy={cy} r="7" className="gauge__hub" />
        <text x={cx} y="124" textAnchor="middle" className="gauge__text">
          {text}
        </text>
      </svg>
      <figcaption className="gauge__label">{label}</figcaption>
    </figure>
  );
}
