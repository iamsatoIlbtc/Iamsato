import { cx } from "@/lib/cx";

/**
 * The IlBTC mark: a red disc cut by a rising wedge, beside two bars of different height that read as
 * "I" and "l". Built from design tokens so it follows the active theme.
 */
export function Emblem({
  size = 64,
  wordmark,
  mono,
  className,
}: {
  size?: number;
  wordmark?: boolean;
  mono?: boolean;
  className?: string;
}) {
  const mark = (
    <svg
      className="ilb-emblem__mark"
      width={size}
      height={size}
      viewBox="0 0 120 120"
      focusable="false"
      role={wordmark ? undefined : "img"}
      aria-label={wordmark ? undefined : "IlBTC"}
      aria-hidden={wordmark ? true : undefined}
    >
      <circle className="ilb-emblem__disc" cx="76" cy="52" r="38" />
      <rect className="ilb-emblem__bar" x="8" y="8" width="16" height="104" />
      <rect className="ilb-emblem__bar" x="32" y="40" width="16" height="72" />
      <polygon
        className="ilb-emblem__wedge"
        points="52,112 116,30 116,50 76,112"
      />
    </svg>
  );
  return (
    <span className={cx("ilb-emblem", mono && "ilb-emblem--mono", className)}>
      {mark}
      {wordmark ? (
        <span
          className="ilb-emblem__word"
          style={{ fontSize: Math.round(size * 0.8) }}
          aria-label="IlBTC"
        >
          <span aria-hidden="true">I</span>
          <span className="ilb-emblem__l" aria-hidden="true">
            l
          </span>
          <span aria-hidden="true">BTC</span>
        </span>
      ) : null}
    </span>
  );
}
