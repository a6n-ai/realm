"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";

/** Pixels a second the row drifts on its own. */
const DRIFT = 34;
/** After the visitor moves the row, leave it alone this long before drifting again. */
const HANDS_OFF_MS = 2600;

/** One row of photo cards that drifts sideways without end, and that the visitor can also scroll, swipe or step through.
 *  The cards are laid out twice; when the first run has gone by, the row jumps back by exactly one run, which looks like nothing.
 *  It rests under the pointer, under a finger, with keyboard focus inside, off screen, and for visitors who asked for less motion. */
export function PrepLineRow({ items }: { items: { src: string; name: string }[] }) {
  const row = useRef<HTMLDivElement>(null);
  const hold = useRef({ hover: false, focus: false, until: 0, seen: false });

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const run = () => el.scrollWidth / 2;
    // Keep the scroll position inside the first run, whichever way the visitor went.
    const wrap = () => {
      if (el.scrollLeft >= run()) el.scrollLeft -= run();
      else if (el.scrollLeft <= 0) el.scrollLeft += run();
    };
    el.scrollLeft = 1;
    el.addEventListener("scroll", wrap, { passive: true });
    const seen = new IntersectionObserver(([e]) => { hold.current.seen = !!e?.isIntersecting; });
    seen.observe(el);

    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const tick = (now: number) => {
      const h = hold.current;
      const dt = Math.min(64, now - last);
      last = now;
      if (!calm && h.seen && !h.hover && !h.focus && now > h.until && !document.hidden) {
        // scrollLeft is whole pixels in some browsers, so carry the fraction to the next frame.
        carry += (DRIFT * dt) / 1000;
        const step = Math.floor(carry);
        if (step > 0) { el.scrollLeft += step; carry -= step; }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); el.removeEventListener("scroll", wrap); };
  }, []);

  const rest = () => { hold.current.until = performance.now() + HANDS_OFF_MS; };
  const step = (dir: 1 | -1) => {
    const el = row.current;
    if (!el) return;
    rest();
    el.scrollBy({ left: dir * Math.min(el.clientWidth * 0.7, 640), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const cards = (hidden: boolean) => items.map((t, i) => (
    <li key={`${hidden ? "b" : "a"}-${t.src}`} data-tone={i % 5} aria-hidden={hidden || undefined}>
      <img src={t.src} alt="" width={560} height={747} loading="lazy" decoding="async" draggable={false} />
      <strong>{t.name}</strong>
    </li>
  ));

  return (
    <div className="hg-line">
      <div
        ref={row}
        className="hg-line__track"
        tabIndex={0}
        role="group"
        aria-label="Meals from the kitchen"
        onPointerEnter={(e) => { if (e.pointerType === "mouse") hold.current.hover = true; }}
        onPointerLeave={() => { hold.current.hover = false; }}
        onTouchStart={rest}
        onTouchMove={rest}
        onWheel={rest}
        onFocus={() => { hold.current.focus = true; }}
        onBlur={() => { hold.current.focus = false; }}
      >
        <ul>{cards(false)}{cards(true)}</ul>
      </div>
      <div className="hg-rail__nav">
        <button type="button" aria-label="Earlier meals" onClick={() => step(-1)}><ArrowLeft aria-hidden className="size-5" strokeWidth={2.2} /></button>
        <button type="button" aria-label="More meals" onClick={() => step(1)}><ArrowRight aria-hidden className="size-5" strokeWidth={2.2} /></button>
      </div>
    </div>
  );
}
