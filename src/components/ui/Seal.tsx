import { cx } from "@/lib/cx";

/**
 * The SATO seal: a red stamp carrying the IlBTC bars in negative. It marks words that SATO.AI wrote,
 * the way a signature stamp marks a letter. It is an AI persona's mark, never a signature of a person.
 */
export function Seal({
  size = 40,
  className,
  title = "SATO.AI seal",
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      className={cx("ilb-seal", className)}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
      focusable="false"
    >
      <rect
        className="ilb-seal__plate"
        x="3"
        y="3"
        width="58"
        height="58"
        rx="5"
      />
      <rect
        className="ilb-seal__inset"
        x="8"
        y="8"
        width="48"
        height="48"
        rx="2"
      />
      <rect className="ilb-seal__ink" x="19" y="16" width="8" height="32" />
      <rect className="ilb-seal__ink" x="31" y="26" width="8" height="22" />
      <polygon className="ilb-seal__ink" points="42,48 50,26 50,34 47,48" />
    </svg>
  );
}
