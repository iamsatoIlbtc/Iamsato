import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

const TITLE = { loading: "Loading", empty: "No data", error: "Error" } as const;

export function StateBlock({
  kind,
  title,
  action,
  className,
  children,
}: {
  kind: keyof typeof TITLE;
  title?: string;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cx("ilb-state", `ilb-state--${kind}`, className)}
      role={kind === "error" ? "alert" : "status"}
      aria-busy={kind === "loading" ? true : undefined}
    >
      <div className="ilb-state__title">
        {"> "}
        {title ?? TITLE[kind]}
        {kind === "loading" ? (
          <span className="ilb-state__cursor" aria-hidden="true" />
        ) : null}
      </div>
      {children ? <div className="ilb-state__body">{children}</div> : null}
      {action ? <div className="ilb-state__action">{action}</div> : null}
    </div>
  );
}
