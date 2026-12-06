import type { Result } from "@/lib/data";
import type { Status } from "@/components/ui";

export type TableProps<T> = {
  rows: T[];
  state: "ready" | "empty" | "error";
  emptyMessage?: string;
  errorMessage?: string;
};

/** Map a data Result to DataTable props, with an honest message for each non-ready state. */
export function tableOf<T>(
  r: Result<T[]>,
  emptyMessage: string,
): TableProps<T> {
  if (r.kind === "ok")
    return {
      rows: r.data,
      state: r.data.length ? "ready" : "empty",
      emptyMessage,
    };
  if (r.kind === "unconfigured")
    return {
      rows: [],
      state: "empty",
      emptyMessage: "Nothing has been recorded yet.",
    };
  return {
    rows: [],
    state: "error",
    errorMessage: `The database returned an error: ${r.message}`,
  };
}

/** Value + status for a StatBlock fed by a database count. */
export function countStat(r: Result<number>): {
  value: string | null;
  status: Status;
  source: string;
} {
  if (r.kind === "ok")
    return {
      value: r.data.toLocaleString("en-US"),
      status: "database",
      source: "Supabase · live count",
    };
  if (r.kind === "unconfigured")
    return { value: null, status: "pending", source: "No data yet" };
  return { value: null, status: "rejected", source: "Temporarily unavailable" };
}
