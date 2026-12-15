"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

const KEY = "ilbtc.welcome.v1";
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true;
  }
};
function dismiss() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* private mode: the banner simply returns next visit */
  }
  listeners.forEach((l) => l());
}

/** A one-line invitation for people who have not taken the walkthrough. Gone for good once dismissed. */
export function WelcomeBanner() {
  const pathname = usePathname();
  const dismissed = useSyncExternalStore(subscribe, read, () => true);
  const hidden =
    dismissed ||
    pathname === "/" ||
    pathname === "/start" ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/admin");
  if (hidden) return null;
  return (
    <aside className="walk__banner" aria-label="First time here">
      <p>
        First time here?
        <span className="walk__banner-more">
          {" "}
          Five steps take you from nothing to a working agent.
        </span>
      </p>
      <div className="walk__banner-actions">
        <Link href="/start" onClick={dismiss}>
          Start here
        </Link>
        <button
          type="button"
          className="ilb-btn ilb-btn--ghost ilb-btn--sm"
          onClick={dismiss}
        >
          Not now
        </button>
      </div>
    </aside>
  );
}
