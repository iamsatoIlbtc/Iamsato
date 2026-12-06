import { cx } from "@/lib/cx";
import { StatusBadge, type Status } from "./StatusBadge";

export function StatBlock({
  label,
  value,
  unit,
  status,
  source,
  className,
}: {
  label: string;
  /** null or empty renders NO DATA. */
  value?: string | number | null;
  unit?: string;
  status: Status;
  source?: string;
  className?: string;
}) {
  const empty = value == null || value === "";
  return (
    <div className={cx("ilb-stat", className)}>
      <div className="ilb-stat__label">{label}</div>
      <div className={cx("ilb-stat__value", empty && "is-empty")}>
        {empty ? "NO DATA" : value}
        {!empty && unit ? <span className="ilb-stat__unit">{unit}</span> : null}
      </div>
      <div className="ilb-stat__meta">
        <StatusBadge status={status} />
        <span className="ilb-stat__source">
          {source ?? (empty ? "No data yet" : "")}
        </span>
      </div>
    </div>
  );
}
