"use client";

import { useEffect } from "react";

// Never hide text. .lp-bento is a sideways swipe row, so it reveals as one.
const TARGETS = [
  ".lp-bento", ".lp-faq__list details", ".tg-review-glass",
  ".lp-menu__main", ".lp-menu__aside > .ss-fit", ".lp-offers__carousel", ".tg-deliver__panel",
].join(",");

/** Desktop scroll timelines kept ~140 GPU layers alive and mobile browsers killed the tab; a transition does not. */
export function PhoneReveal() {
  useEffect(() => {
    if (!matchMedia("(max-width: 767px) and (prefers-reduced-motion: no-preference)").matches) return;
    const els = [...document.querySelectorAll<HTMLElement>(TARGETS)].filter((el) => el.getBoundingClientRect().top > innerHeight);
    const io = new IntersectionObserver((entries) => {
      let i = 0;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.style.setProperty("--reveal-i", String(Math.min(i++, 3)));
        el.dataset.in = "";
        io.unobserve(el);
      }
    });
    for (const el of els) { el.dataset.reveal = ""; io.observe(el); }
    return () => io.disconnect();
  }, []);
  return null;
}
