import { useId, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { StatusBadge, type Status } from "./StatusBadge";

export function Panel({
  title,
  index,
  status,
  tone = "default",
  raised,
  className,
  children,
}: {
  title: string;
  index?: string | number;
  status?: Status;
  tone?: "default" | "alert";
  raised?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className={cx(
        "ilb-panel",
        tone === "alert" && "ilb-panel--alert",
        raised && "ilb-panel--raised",
        className,
      )}
      aria-labelledby={id}
    >
      <header className="ilb-panel__head">
        {index != null ? (
          <span className="ilb-panel__index">{index}</span>
        ) : null}
        <h3 className="ilb-panel__title" id={id}>
          {title}
        </h3>
        {status ? <StatusBadge status={status} /> : null}
      </header>
      <div className="ilb-panel__body">{children}</div>
    </section>
  );
}
