"use client";

import { useEffect, useState } from "react";

/** The count-up's length: under 300 ms, as every UI motion here. */
const DURATION_MS = 280;

interface CountUpProps {
  value: number;
  format: (value: number) => string;
  /** Count up from 0 (a workout just finished); otherwise, and with reduced motion, it's just the number. */
  animate: boolean;
}

/** A number that ticks up to its value, eased out, once (craft rules: count numbers up). */
export function CountUp({ value, format, animate }: CountUpProps) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const started = performance.now();
    const step = (at: number) => {
      const progress = Math.min((at - started) / DURATION_MS, 1);
      setShown(value * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [animate, value]);

  return <span className="font-mono tabular-nums">{format(shown)}</span>;
}
