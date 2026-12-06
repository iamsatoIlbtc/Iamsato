import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { StateBlock } from "./StateBlock";

export type Column<Row> = {
  key: string;
  label: string;
  align?: "left" | "right";
  render?: (row: Row) => ReactNode;
};

export function DataTable<Row extends Record<string, unknown>>({
  columns,
  rows,
  state = "ready",
  rowKey,
  caption,
  emptyMessage = "Nothing recorded yet.",
  errorMessage = "The data could not be loaded.",
  loadingMessage = "Reading the ledger.",
  className,
}: {
  columns: Column<Row>[];
  rows: Row[];
  state?: "ready" | "loading" | "empty" | "error";
  rowKey?: keyof Row & string;
  caption: string;
  emptyMessage?: string;
  errorMessage?: string;
  loadingMessage?: string;
  className?: string;
}) {
  const effective = state === "ready" && rows.length === 0 ? "empty" : state;
  const message =
    effective === "empty"
      ? emptyMessage
      : effective === "error"
        ? errorMessage
        : loadingMessage;
  return (
    <div
      className={cx("ilb-table-wrap", className)}
      role="region"
      aria-label={caption}
      tabIndex={0}
    >
      <table className="ilb-table">
        <caption className="ilb-vh">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={c.align === "right" ? "is-right" : undefined}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {effective === "ready" ? (
            rows.map((row, i) => (
              <tr key={rowKey ? String(row[rowKey]) : i}>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={c.align === "right" ? "is-right" : undefined}
                  >
                    {c.render ? c.render(row) : (row[c.key] as ReactNode)}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length || 1} className="ilb-table__state">
                <StateBlock kind={effective}>{message}</StateBlock>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
