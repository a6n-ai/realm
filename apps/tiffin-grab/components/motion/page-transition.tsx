"use client";

import { ViewTransition, type ReactNode } from "react";
import { usePathname } from "@/lib/web/navigation";

// Navigations tagged nav-forward / nav-back (Link or router.push `transitionTypes`) slide
// that way; every other route change (plain links, browser back) gets a short fade.
const BY_TYPE = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" };

// The per-page boundary can't animate a layout swap, so the root does.
const AREAS = ["/me", "/dashboard", "/subscribe", "/checkout", "/activate"];

function area(pathname: string) {
  return AREAS.find((a) => pathname === a || pathname.startsWith(`${a}/`)) ?? "site";
}

/** Keyed by pathname so ?tab= switches, refreshes and form actions stay still. */
export function PageTransition({ children, fade }: { children: ReactNode; fade?: string }) {
  const pathname = usePathname();
  const by = fade ? { ...BY_TYPE, default: fade } : BY_TYPE;
  return (
    <ViewTransition key={pathname} enter={by} exit={by} default="none">
      <div>{children}</div>
    </ViewTransition>
  );
}

export function AreaTransition({ children }: { children: ReactNode }) {
  const key = area(usePathname());
  return (
    <ViewTransition key={key} enter={BY_TYPE} exit={BY_TYPE} default="none">
      <div className="flex min-h-full flex-1 flex-col">{children}</div>
    </ViewTransition>
  );
}
