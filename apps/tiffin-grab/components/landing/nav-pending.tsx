"use client";

import { useEffect } from "react";
import { usePathname } from "@/lib/web/navigation";
import { leavesHost } from "@/components/cross-host-splash";

// Marks the click at once while a dynamic page renders. Search-only changes are skipped: nothing would clear the mark.
export function NavPending() {
  const pathname = usePathname();

  useEffect(() => {
    delete document.documentElement.dataset.nav;
  }, [pathname]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      // Capture phase: next/link calls preventDefault before a bubbling listener sees the click.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      // A cross-host hop is covered by the splash; dimming too left a washed-out page that Back restored.
      if (leavesHost(a, new URL(location.href))) return;
      const inCustomerApp = (p: string) => p === "/me" || p.startsWith("/me/");
      document.documentElement.dataset.nav = inCustomerApp(url.pathname) && inCustomerApp(location.pathname) ? "orb" : "pending";
      clearTimeout(timer);
      timer = setTimeout(() => delete document.documentElement.dataset.nav, 8000);
    };
    // Back/Forward restores from the bfcache with the mark still on.
    const onShow = () => { clearTimeout(timer); delete document.documentElement.dataset.nav; };
    document.addEventListener("click", onClick, true);
    addEventListener("pageshow", onShow);
    return () => { document.removeEventListener("click", onClick, true); removeEventListener("pageshow", onShow); clearTimeout(timer); };
  }, []);

  return null;
}
