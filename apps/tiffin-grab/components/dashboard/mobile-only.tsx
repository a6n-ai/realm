"use client";

import type { ReactNode } from "react";
import { useIsMobile } from "@foundry/ui/use-mobile";

// Unmounted, not hidden: a hidden GlobalSearch still registers F/⌘K, so only one copy may exist.
export function MobileOnly({ children }: { children: ReactNode }) {
  return useIsMobile() ? children : null;
}
