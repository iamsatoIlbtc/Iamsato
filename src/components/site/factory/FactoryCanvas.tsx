"use client";

import { useEffect, useRef, useState } from "react";
import { mountFactory, type FactoryHandle } from "./scene";

export default function FactoryCanvas({
  variant,
  seed,
  power = 1,
  pulse = 0,
  centered = false,
}: {
  variant: "hero" | "strip";
  seed: number;
  /** 0 = dead hall, 1 = full production. Changing it eases the lights and machines. */
  power?: number;
  /** Increment to fire a one-off flash. */
  pulse?: number;
  centered?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<FactoryHandle | null>(null);
  const powerRef = useRef(power);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    powerRef.current = power;
    handle.current?.setPower(power);
  }, [power]);

  const firstPulse = useRef(true);
  useEffect(() => {
    if (firstPulse.current) {
      firstPulse.current = false;
      return;
    }
    handle.current?.kick();
  }, [pulse]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const h = mountFactory(el, {
      variant,
      seed,
      reducedMotion: reduced,
      power: powerRef.current,
      centered,
    });
    if (!h) {
      setFailed(true);
      return;
    }
    handle.current = h;
    return () => {
      handle.current = null;
      h.dispose();
    };
  }, [variant, seed, centered]);

  return (
    <div
      ref={host}
      className="factory-canvas"
      data-failed={failed || undefined}
    />
  );
}
