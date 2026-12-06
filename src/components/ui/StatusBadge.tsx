import { cx } from "@/lib/cx";

export type Status =
  | "verified"
  | "testnet"
  | "simulation"
  | "proposed"
  | "experimental"
  | "pending"
  | "rejected"
  | "database";

const STATUS: Record<Status, { label: string; glyph: string }> = {
  verified: { label: "Verified on-chain", glyph: "✓" },
  testnet: { label: "Base Sepolia testnet", glyph: "◆" },
  simulation: { label: "Simulation", glyph: "~" },
  proposed: { label: "Proposed", glyph: "?" },
  experimental: { label: "Experimental", glyph: "!" },
  pending: { label: "Pending review", glyph: "…" },
  rejected: { label: "Rejected", glyph: "×" },
  database: { label: "Database record", glyph: "#" },
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: Status;
  label?: string;
  className?: string;
}) {
  const s = STATUS[status] ?? STATUS.proposed;
  return (
    <span
      className={cx("ilb-badge", `ilb-badge--${status}`, className)}
      data-status={status}
    >
      <span className="ilb-badge__glyph" aria-hidden="true">
        {s.glyph}
      </span>
      <span>{label ?? s.label}</span>
    </span>
  );
}
