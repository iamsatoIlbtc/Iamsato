"use client";

import dynamic from "next/dynamic";

const FactoryCanvas = dynamic(() => import("./FactoryCanvas"), { ssr: false });

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Decorative WebGL backdrop. Sits behind content (absolute, inset 0) and is hidden from assistive tech.
 * The scene is an illustration: it never shows protocol data.
 */
export function FactoryStage({
  variant = "hero",
  seed = "hall",
  power = 1,
  pulse = 0,
  veil = "left",
}: {
  variant?: "hero" | "strip";
  seed?: string;
  power?: number;
  pulse?: number;
  /** "left" darkens the left half for a headline; "clear" keeps the hall visible edge to edge. */
  veil?: "left" | "clear";
}) {
  return (
    <div
      className="factory-stage"
      data-variant={variant}
      data-veil={veil}
      aria-hidden="true"
    >
      <FactoryCanvas
        variant={variant}
        seed={hash(seed)}
        power={power}
        pulse={pulse}
        centered={veil === "clear"}
      />
      <div className="factory-stage__veil" />
      <span className="factory-stage__tag">Illustration · not live data</span>
    </div>
  );
}
