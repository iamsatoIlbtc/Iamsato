"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { neighbours } from "@/lib/routes";

/** Previous and next page in the guided order, at the foot of every page that is part of the tour. */
export function NextStep() {
  const pathname = usePathname();
  const { prev, next } = neighbours(pathname);
  if (!prev && !next) return null;
  return (
    <nav className="nextstep" aria-label="Keep going">
      {prev ? (
        <Link className="nextstep__link nextstep__link--prev" href={prev.href}>
          <span className="nextstep__dir">Back</span>
          <span className="nextstep__title">{prev.label}</span>
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link className="nextstep__link nextstep__link--next" href={next.href}>
          <span className="nextstep__dir">Up next</span>
          <span className="nextstep__title">{next.label}</span>
          <span className="nextstep__hint">{next.hint}</span>
        </Link>
      ) : null}
    </nav>
  );
}
