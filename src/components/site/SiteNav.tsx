"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Emblem } from "@/components/ui";
import { cx } from "@/lib/cx";
import { pathMatches } from "@/lib/routes";

export type NavItem = { label: string; href: string; also?: string[] };

export function SiteNav({
  items,
  right,
}: {
  items: NavItem[];
  right?: ReactNode;
}) {
  const pathname = usePathname();
  // Phones get a Menu button. It is tied to the page it was opened on, so moving on closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  return (
    <header className={cx("ilb-nav")}>
      <div className="ilb-nav__ticker" role="note">
        Experimental · Base Sepolia testnet · Not audited · Not financial advice
      </div>
      <div className="ilb-nav__bar">
        <Link className="ilb-nav__brand" href="/" aria-label="IlBTC home">
          <Emblem size={36} wordmark />
        </Link>
        <button
          type="button"
          className="ilb-nav__menu"
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={() => setOpenOn(open ? null : pathname)}
        >
          {open ? "Close" : "Menu"}
        </button>
        <nav id="site-menu" aria-label="Primary" data-open={open || undefined}>
          <ul className="ilb-nav__list">
            {items.map((it) => (
              <li key={it.href}>
                <Link
                  className="ilb-nav__link"
                  href={it.href}
                  aria-current={
                    [it.href, ...(it.also ?? [])].some((h) =>
                      pathMatches(pathname, h),
                    )
                      ? "page"
                      : undefined
                  }
                >
                  {it.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {right ? <div className="ilb-nav__right" data-open={open || undefined}>{right}</div> : null}
      </div>
    </header>
  );
}
