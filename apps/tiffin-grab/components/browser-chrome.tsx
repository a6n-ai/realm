"use client";

import { useEffect } from "react";
import { usePathname } from "@/lib/web/navigation";
import { useTheme } from "@foundry/themes";

function setMeta(name: string, content: string) {
  // One tag, no media query: a light/dark pair follows the OS setting and ignores the in-app choice.
  document.querySelectorAll(`meta[name="${name}"]`).forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = name;
  meta.content = content;
  document.head.appendChild(meta);
}

/** Chrome and Safari before 26 colour their bars from `theme-color`. Safari 26 ignores it and samples html/body, the edge
 * elements and `<meta name="color-scheme">`, re-read live. Colour comes from <body>: each area sets its own. */
export function BrowserChrome() {
  const { resolvedTheme } = useTheme();
  const pathname = usePathname();

  useEffect(() => {
    const body = document.body;
    // What the body rules in globals.css key on.
    const mode = () => `${document.querySelector("[data-mode]")?.getAttribute("data-mode")} ${document.querySelector(".order-flow") !== null}`;
    let painted = mode();
    const paint = () => {
      body.style.backgroundColor = "";
      const color = getComputedStyle(body).backgroundColor;
      for (const el of [document.documentElement, body]) el.style.backgroundColor = color;
      document.documentElement.style.colorScheme = resolvedTheme;
      setMeta("color-scheme", resolvedTheme);
      setMeta("theme-color", color);
    };
    paint();
    // A mode switch keeps the path, and the inline colour above would hold the old mode's ground.
    const watch = new MutationObserver(() => {
      if (mode() === painted) return;
      painted = mode();
      paint();
    });
    watch.observe(body, { subtree: true, childList: true, attributeFilter: ["data-mode"] });
    return () => watch.disconnect();
  }, [resolvedTheme, pathname]);

  // Safari samples these edge strips. z above header and tab bar (z-40), below sheets (z-50) so a scrim tints the bars.
  const strip = "pointer-events-none fixed inset-x-0 z-[45] bg-background [body:has(>[data-mode-wash])_&]:hidden";
  // No strips over a full-bleed hero or the public site: they read as a bar at the edge. Keyed on what is on the page,
  // not the pathname, because public pages are rewritten to /site/<org>.
  return (
    <>
      <div aria-hidden className={`${strip} top-0 h-1.5 [body:has(.lp-hero)_&]:hidden [body:has(.tg-land)_&]:hidden`} />
      <div aria-hidden className={`${strip} -bottom-2 h-3 [body:has(.tg-land)_&]:hidden`} />
    </>
  );
}
