"use client";

import { useEffect } from "react";

// Mirrors Safari 26's bottom bar (measured on iOS): collapses after ~32px of scrolling down, reopens after ~62px up
// within one touch, always open at the top and end of the page.
const COLLAPSE_PX = 32;
const EXPAND_PX = 62;

/** `anchor` is where the current one-direction run started. */
export type ChromeScroll = { last: number; anchor: number; compact: boolean };

export function chromeStep(s: ChromeScroll, y: number, atEnd: boolean): ChromeScroll {
  const turned = y !== s.last && (y > s.last) !== (s.last > s.anchor);
  const anchor = turned ? s.last : s.anchor;
  const compact = y <= 0 || atEnd ? false
    : y - anchor >= COLLAPSE_PX ? true
    : anchor - y >= EXPAND_PX ? false
    : s.compact;
  return { last: y, anchor, compact };
}

/** A new touch starts a new count, as in Safari. */
export const chromeTouch = (s: ChromeScroll, y: number): ChromeScroll => ({ ...s, last: y, anchor: y });

export const isChromeCompact = () => document.documentElement.dataset.chrome === "compact";
export const expandChrome = () => { delete document.documentElement.dataset.chrome; };

export function useCompactChrome() {
  useEffect(() => {
    const root = document.documentElement;
    let s: ChromeScroll = { last: scrollY, anchor: scrollY, compact: false };
    const onScroll = () => {
      // A tap opens the dock without a scroll, so start from what the page shows.
      s = chromeStep({ ...s, compact: isChromeCompact() }, scrollY, scrollY + innerHeight >= root.scrollHeight - 4);
      if (s.compact) root.dataset.chrome = "compact";
      else expandChrome();
    };
    const onTouch = () => { s = chromeTouch(s, scrollY); };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("touchstart", onTouch, { passive: true });
    return () => { removeEventListener("scroll", onScroll); removeEventListener("touchstart", onTouch); expandChrome(); };
  }, []);
}
