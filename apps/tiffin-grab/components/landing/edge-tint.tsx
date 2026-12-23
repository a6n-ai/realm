"use client";

import { useEffect } from "react";
import { usePathname } from "@/lib/web/navigation";

// The html background follows the section at the screen edge, so overscroll and Safari's status bar strip match it.
// Nothing is drawn: fixed 1px edge lines showed as bars on iOS 26.
const SKIP = ".tg-bar, .tg-pill, .tg-consent";

// A gradient-only band has a transparent background-color: take the stops of its last gradient.
function gradientColour(image: string, edge: "top" | "bottom"): string | null {
  if (!image || image === "none") return null;
  const base = image.slice(Math.max(image.lastIndexOf("linear-gradient("), image.lastIndexOf("radial-gradient(")));
  const stops = (base.match(/rgba?\([^)]+\)/g) ?? []).filter((c) => !/,\s*0\)$/.test(c));
  return (edge === "top" ? stops[0] : stops.at(-1)) ?? null;
}

function colourAt(y: number, minWidth = 0.9): string | null {
  for (const el of document.elementsFromPoint(innerWidth / 2, y)) {
    if (el.closest(SKIP)) continue;
    // Only a full-width band counts.
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      if (n.getBoundingClientRect().width < innerWidth * minWidth) continue;
      const cs = getComputedStyle(n);
      const bg = cs.backgroundColor;
      if (bg && bg !== "transparent" && !bg.endsWith(", 0)")) return bg;
      const g = gradientColour(cs.backgroundImage, y < innerHeight / 2 ? "top" : "bottom");
      if (g) return g;
    }
  }
  return null;
}

export function EdgeTint() {
  // A route change swaps content without a scroll.
  const path = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    let last = 0;
    let trail: ReturnType<typeof setTimeout> | undefined;
    const paint = () => {
      const top = colourAt(1, 0.97), bottom = colourAt(innerHeight - 1, 0.97);
      // Near the page end the bottom overscroll is what shows, so follow that edge.
      const nearEnd = scrollY + innerHeight > root.scrollHeight - innerHeight * 0.5;
      const edge = nearEnd ? bottom ?? top : top;
      if (edge) root.style.backgroundColor = edge;
    };
    // Time throttle plus a trailing paint: a requestAnimationFrame gate could stick in a background tab.
    const queue = () => {
      clearTimeout(trail);
      const now = performance.now();
      if (now - last > 120) { last = now; paint(); }
      trail = setTimeout(paint, 160);
    };
    // The first paint can land before layout settles.
    paint();
    const late = setTimeout(queue, 600);
    addEventListener("load", queue, { once: true });
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    return () => {
      clearTimeout(trail);
      clearTimeout(late);
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      root.style.removeProperty("background-color");
    };
  }, [path]);
  return null;
}
