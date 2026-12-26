"use client";

import { useEffect, useRef, useState } from "react";
import { apexRedirects } from "@/lib/routing/apex";
import { BrandWordmark } from "@/components/brand-logo";
import { apexOf, clearSplashFlag, raiseSplashFlag } from "@/lib/splash/handoff";
import { ThinkingOrb } from "@/components/thinking-orb";

// Cross-host and cross-stylesheet moves are full loads (a white blur on iOS). The page left raises the splash and sets a
// flag; the page opened keeps it up from first paint (lib/splash/handoff.ts).

/** Dispatch before a full-page navigation this component cannot see (location.assign). */
export const SPLASH_EVENT = "tg:splash";
export const showSplash = () => dispatchEvent(new Event(SPLASH_EVENT));

export function leavesHost(a: HTMLAnchorElement, here: URL): boolean {
  if (a.target && a.target !== "_self") return false;
  if (a.hasAttribute("download")) return false;
  return crossesHost(new URL(a.href, here), here);
}

/** True for a move between the client's own domains; false for a page on this host and for other sites. */
export function crossesHost(to: URL, here: URL): boolean {
  const apex = apexOf(here.hostname);
  if (!apex || !/^https?:$/.test(to.protocol)) return false;
  if (to.origin !== here.origin) return to.hostname === apex || to.hostname.endsWith(`.${apex}`);
  return apexRedirects(to.pathname, here.hostname);
}

type Phase = false | "leave" | "arrive";
const FADE_MS = 320;

export function CrossHostSplash() {
  const [phase, setPhase] = useState<Phase>(false);
  const baseRef = useRef<HTMLDivElement>(null), silkRef = useRef<HTMLDivElement>(null), rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (document.documentElement.dataset.splash === "arrive") setPhase("arrive");
  }, []);

  useEffect(() => {
    const raise = () => {
      raiseSplashFlag();
      document.documentElement.dataset.splash = "leave";
      setPhase("leave");
    };
    const onClick = (e: MouseEvent) => {
      // No defaultPrevented check: next/link cancels the click, and a link the apex 302s to app. still ends in a full load.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (a instanceof HTMLAnchorElement && leavesHost(a, new URL(location.href))) raise();
    };
    // A bfcache restore brings the old page back with the splash up.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && document.documentElement.dataset.splash) { delete document.documentElement.dataset.splash; setPhase(false); }
    };
    addEventListener("click", onClick);
    addEventListener(SPLASH_EVENT, raise);
    addEventListener("pageshow", onShow);
    return () => { removeEventListener("click", onClick); removeEventListener(SPLASH_EVENT, raise); removeEventListener("pageshow", onShow); };
  }, []);

  useEffect(() => {
    if (!phase) return;
    const html = document.documentElement, reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let alive = true, disposeBg: (() => void) | undefined;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const hide = () => {
      html.dataset.splash = "out";
      timers.push(setTimeout(() => { if (html.dataset.splash === "out") delete html.dataset.splash; if (alive) setPhase(false); }, FADE_MS));
    };
    if (baseRef.current && silkRef.current) {
      import("@/lib/splash/background")
        .then(({ mountSplashBackground }) => mountSplashBackground(baseRef.current!, silkRef.current!, html.classList.contains("dark"), reduce))
        .then((d) => { if (alive) { disposeBg = d; rootRef.current?.setAttribute("data-shader", ""); } else d(); })
        .catch(() => { /* no WebGL: the CSS aurora stays */ });
    }
    if (phase === "leave") timers.push(setTimeout(hide, 10_000)); // An aborted load (download, stop) must not leave it up.
    if (phase === "arrive") {
      clearSplashFlag();
      // Let the content paint under it, then fade; never longer than a few seconds.
      const ready = () => timers.push(setTimeout(hide, 300));
      if (document.readyState === "complete") ready(); else addEventListener("load", ready, { once: true });
      timers.push(setTimeout(hide, 5000));
    }
    return () => { alive = false; disposeBg?.(); timers.forEach(clearTimeout); rootRef.current?.removeAttribute("data-shader"); };
  }, [phase]);

  return (
    <div ref={rootRef} className="tg-splash" role="status" aria-live="polite" aria-label={phase ? "Loading TiffinGrab" : undefined} aria-hidden={!phase}>
      <div className="tg-splash__aurora" aria-hidden><i /><i /><i /><i /><i /></div>
      <div className="tg-splash__shader" aria-hidden><div ref={baseRef} /><div ref={silkRef} className="tg-splash__silk" /></div>
      <div className="tg-splash__orb"><ThinkingOrb size={140} steps /></div>
      <div className="tg-splash__brand" aria-hidden>
        {/* A plain img: the mark must be there before any script runs. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/mark.svg" alt="" width={34} height={34} className="tg-splash__mark" />
        <BrandWordmark className="tg-splash__word" />
      </div>
    </div>
  );
}
