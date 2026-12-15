"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { currentPage, sectionOf } from "@/lib/routes";

/** The pages of the section you are in, under the top menu. Hidden on pages outside the guided tour. */
export function SectionNav() {
  const pathname = usePathname();
  const section = sectionOf(pathname);
  if (!section) return null;
  const here = currentPage(section, pathname);
  return (
    <nav className="sectionnav" aria-label={`${section.label} pages`}>
      <span className="sectionnav__name">{section.label}</span>
      <ul>
        {section.pages.map((p) => (
          <li key={p.href}>
            <Link
              href={p.href}
              aria-current={p.href === here?.href ? "page" : undefined}
            >
              {p.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
