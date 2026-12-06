"use client";

import { useEffect, useState } from "react";

function fmt(ms: number): string {
  if (ms <= 0) return "00:00:00";
  const s = Math.floor(ms / 1000);
  const hh = Math.floor(s / 3600)
    .toString()
    .padStart(2, "0");
  const mm = Math.floor((s % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const ss = (s % 60).toString().padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** Counts down to a real ISO timestamp supplied by the server. Renders a placeholder until mounted. */
export function Countdown({ to, label }: { to: string; label: string }) {
  const [text, setText] = useState("--:--:--");
  useEffect(() => {
    const target = new Date(to).getTime();
    const tick = () => setText(fmt(target - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [to]);
  return (
    <time dateTime={to} aria-label={label} suppressHydrationWarning>
      {text}
    </time>
  );
}
