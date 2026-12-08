"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import { transitions } from "@/lib/motion/tokens";

interface AnimatedNumberProps {
  value: number;
  format?: (n: number) => string;
  className?: string;
}

export function AnimatedNumber({ value, format = (n) => String(Math.round(n)), className }: AnimatedNumberProps) {
  const reduce = useReducedMotion();
  const [animated, setAnimated] = useState(value);
  // With reduced motion show the value itself rather than setting state from the effect.
  const display = reduce ? value : animated;
  const setDisplay = setAnimated;

  useEffect(() => {
    if (reduce) return;
    let cancelled = false;
    let controls: { stop: () => void } | undefined;
    // animate() pulls in motion's whole engine; load on demand.
    void import("motion").then(({ animate }) => {
      if (cancelled) return;
      controls = animate(display, value, {
        ...transitions.easeSlow,
        onUpdate: (v) => setDisplay(v),
      });
    });
    return () => {
      cancelled = true;
      controls?.stop();
    };
    // `display` excluded: animate from the current value only when the target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);

  return <span className={`tabular-nums ${className ?? ""}`}>{format(display)}</span>;
}
