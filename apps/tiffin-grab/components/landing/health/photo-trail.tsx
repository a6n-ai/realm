"use client";

import { useEffect, useRef } from "react";

/** How far the pointer travels before the next photo drops. */
const STEP_PX = 130;
const POOL = 8;

/** A trail of meal photos behind the pointer: each one pops in where the pointer is, tips a little, and fades.
 *  Mouse only, and not for visitors who asked for less motion. The photos are decoration, hidden from readers. */
export function PhotoTrail({ photos }: { photos: string[] }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    const host = el?.parentElement;
    if (!el || !host || photos.length === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cards = [...el.querySelectorAll<HTMLImageElement>("img")];
    let last: { x: number; y: number } | null = null;
    let next = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (last && Math.hypot(x - last.x, y - last.y) < STEP_PX) return;
      last = { x, y };
      const card = cards[next % cards.length]!;
      card.src = photos[next % photos.length]!;
      next++;
      const tilt = (next % 2 ? -1 : 1) * (4 + (next % 5) * 2);
      card.style.left = `${x}px`;
      card.style.top = `${y}px`;
      card.animate(
        [
          { opacity: 0, transform: `translate(-50%, -50%) scale(0.6) rotate(${tilt * 2}deg)` },
          { opacity: 1, transform: `translate(-50%, -50%) scale(1) rotate(${tilt}deg)`, offset: 0.18 },
          { opacity: 1, transform: `translate(-50%, -54%) scale(1) rotate(${tilt}deg)`, offset: 0.7 },
          { opacity: 0, transform: `translate(-50%, -40%) scale(0.92) rotate(${tilt}deg)` },
        ],
        { duration: 1100, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    };
    host.addEventListener("pointermove", onMove, { passive: true });
    return () => host.removeEventListener("pointermove", onMove);
  }, [photos]);

  return (
    <div ref={box} className="hg-trail" aria-hidden>
      {Array.from({ length: POOL }, (_, i) => <img key={i} alt="" width={560} height={747} decoding="async" />)}
    </div>
  );
}
