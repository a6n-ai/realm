"use client";

import { useEffect } from "react";
import { leavesHost } from "@/components/cross-host-splash";

// A link the apex redirects to app. is a full load. The router would fetch it from the apex and get the redirect.
export function HostBoundary() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return;
      const here = new URL(location.href);
      const to = new URL(a.href, here);
      if (to.origin !== here.origin || !leavesHost(a, here)) return;
      e.preventDefault();
      location.assign(to.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
