"use client";

import Link from "next/link";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { preload } from "react-dom";

/** A size's link in the price list: preloads the page and photo on hover or touch, and leaves its row in the URL so back returns to it. */
export function SizeLink({ href, anchor, image, className, children }: { href: string; anchor: string; image?: string; className?: string; children: ReactNode }) {
  const [warm, setWarm] = useState(false);
  // The photo is fetched with the page, so it does not pop in after the fade.
  const on = () => {
    setWarm(true);
    if (image) preload(image, { as: "image" });
  };
  return (
    // Not prefetched on sight: the list holds every size.
    <Link href={href} prefetch={warm ? null : false} className={className} onPointerEnter={on} onTouchStart={on} onFocus={on} onClick={() => window.history.replaceState(null, "", `#${anchor}`)}>
      {children}
    </Link>
  );
}

/** Coming back to a size's row: opens the folded sections around it and picks its diet, before the page is painted. */
export function RevealSize() {
  useLayoutEffect(() => {
    const hash = window.location.hash.slice(1);
    const row = hash.startsWith("size-") ? document.getElementById(hash) : null;
    if (!row) return;
    for (let el = row.parentElement; el; el = el.parentElement) if (el instanceof HTMLDetailsElement) el.open = true;
    const plan = row.closest<HTMLElement>("[data-plan]")?.dataset.plan;
    const diet = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="diet"]')).find((i) => i.value === plan);
    if (diet) diet.checked = true;
    row.scrollIntoView({ block: "center", behavior: "instant" });
    row.querySelector("a")?.focus({ preventScroll: true });
  }, []);
  return null;
}
