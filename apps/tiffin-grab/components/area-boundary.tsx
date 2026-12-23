"use client";

import { useEffect } from "react";
import { isAppPath } from "@/lib/routing/apex";
import { showSplash } from "@/components/cross-host-splash";

// The public site and the app ship separate Tailwind builds, which fight over the same utilities in one document,
// so a link that crosses between them loads the page fresh.
export function AreaBoundary() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || isAppPath(to.pathname) === isAppPath(location.pathname)) return;
      e.preventDefault();
      showSplash();
      location.assign(to.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
