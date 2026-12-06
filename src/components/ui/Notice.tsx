import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

const LABEL = {
  experimental: "Experimental",
  risk: "Risk disclosure",
  info: "Notice",
  success: "Confirmed",
  error: "Error",
} as const;

export type NoticeKind = keyof typeof LABEL;

export function Notice({
  kind = "info",
  title,
  className,
  children,
}: {
  kind?: NoticeKind;
  title?: string;
  className?: string;
  children?: ReactNode;
}) {
  const hazard = kind === "experimental" || kind === "risk";
  return (
    <div
      className={cx("ilb-notice", `ilb-notice--${kind}`, className)}
      role={kind === "error" ? "alert" : "note"}
    >
      {hazard ? <div className="ilb-notice__bar" aria-hidden="true" /> : null}
      <div className="ilb-notice__label">{LABEL[kind]}</div>
      <div className="ilb-notice__body">
        {title ? <strong className="ilb-notice__title">{title}</strong> : null}
        {children}
      </div>
    </div>
  );
}

/** Standard footer disclosure for any page touching tokens, escrow, rewards or the treasury. */
export function RiskNotice() {
  return (
    <Notice kind="risk">
      IlBTC is experimental software running on Base Sepolia testnet only. It is
      unaudited. Tokens may lose all value, and nothing here is financial
      advice. Burning COAL does not transfer value to ILBTC, and market
      liquidity is not collateral.
    </Notice>
  );
}
