"use client";

import type { ReactNode } from "react";
import { LazyMotion } from "motion/react";

// The engine loads after first paint; `m.*` elements hold their `initial` style until then.
const loadFeatures = () => import("./motion-features").then((mod) => mod.default);

export function MotionProvider({ children }: { children: ReactNode }) {
  return <LazyMotion features={loadFeatures}>{children}</LazyMotion>;
}
