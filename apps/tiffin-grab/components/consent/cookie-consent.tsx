"use client";

import { CircleCheck, CircleX, Cookie } from "lucide-react";
import Link from "@/lib/web/link";
import { usePathname } from "@/lib/web/navigation";
import { useEffect, useRef, useState } from "react";
import { CONSENT_COOKIE, CONSENT_VERSION, consentCookieDomain, parseConsent, type Consent } from "@/lib/consent";
import { UTM_COOKIE, UTM_MAX_AGE, serializeUtm, utmFromSearch } from "@/lib/utm";
import { sessionStore } from "@foundry/ui/safe-storage";
import { consentCardOn } from "./card-visible";

// Canadian rules (PIPEDA; Quebec Law 25 s. 8.1): trackers stay OFF until a yes, "no" is as easy as "yes", and the choice
// can be changed. Server-side sends check the same cookie, which lives on the registrable domain.

// Ask again after 12 months, or when CONSENT_VERSION changes.
const MAX_AGE = 60 * 60 * 24 * 365;
const OPEN_EVENT = "tg:consent-open";
// Never asked on arrival: at a MOMENT_EVENT or after this much reading, once per visit.
const MOMENT_EVENT = "tg:consent-moment";
const ASK_DEPTH = 1.5;
// Matches the animation in cookie-consent.css.
const EXIT_MS = 560;
// Unanswered, it stays MIN_SHOW_MS (it often appears mid-flick), then folds away. Silence is "no".
const MIN_SHOW_MS = 8000;
const SNOOZE_SCROLL = 2;
const SNOOZE_KEY = "tg-consent-asked";

const QUESTIONS: Record<string, string> = {
  "/pricing": "Help us see which plans people compare?",
  "/menu": "Help us see which dishes people look at?",
  "/refer": "Help us see how friends find us?",
};
const question = (path: string) => QUESTIONS[path] ?? "Help us see which pages help you pick a tiffin?";

export function consentMoment() { dispatchEvent(new Event(MOMENT_EVENT)); }
const snoozed = () => sessionStore.get(SNOOZE_KEY) === "1";

function readConsent(): Consent | null {
  const raw = document.cookie.split("; ").find((c) => c.startsWith(`${CONSENT_COOKIE}=`))?.slice(CONSENT_COOKIE.length + 1);
  return parseConsent(raw);
}

function writeConsent(analytics: boolean): Consent {
  const c: Consent = { v: CONSENT_VERSION, analytics, at: Date.now() };
  const secure = location.protocol === "https:" ? "; Secure" : "";
  const domain = consentCookieDomain(location.hostname);
  // A host-only cookie would shadow the shared one on this host: clear it first.
  if (domain) document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`;
  document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(c))}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${domain ? `; Domain=.${domain}` : ""}${secure}`;
  if (analytics) writeUtm();
  else for (const d of ["", domain ? `; Domain=.${domain}` : ""]) document.cookie = `${UTM_COOKIE}=; Max-Age=0; Path=/${d}`;
  return c;
}

/** The utm_* landing request arrived before consent (the proxy skipped it): save the tags now. */
function writeUtm() {
  const utm = utmFromSearch(location.search);
  if (!utm) return;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  const domain = consentCookieDomain(location.hostname);
  document.cookie = `${UTM_COOKIE}=${encodeURIComponent(serializeUtm(utm))}; Max-Age=${UTM_MAX_AGE}; Path=/; SameSite=Lax${domain ? `; Domain=.${domain}` : ""}${secure}`;
}

let gaLoaded = false;
function loadAnalytics() {
  if (gaLoaded) return;
  gaLoaded = true;
  const s = document.createElement("script");
  // The route falls back to the main site.
  const site = document.querySelector("[data-site]")?.getAttribute("data-site");
  s.src = site ? `/api/analytics?site=${encodeURIComponent(site)}` : "/api/analytics";
  s.async = true;
  document.body.appendChild(s);
}

// Withdrawing consent: stop GA and drop its cookies; a reload clears the loaded script.
function stopAnalytics() {
  const w = window as unknown as { gtag?: (...a: unknown[]) => void };
  w.gtag?.("consent", "update", { analytics_storage: "denied", ad_storage: "denied" });
  (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.("consent", "revoke");
  const host = location.hostname.split(".").slice(-2).join(".");
  for (const c of document.cookie.split("; ")) {
    const name = c.split("=")[0];
    if (name && /^(_ga|_fbp|_fbc|tg_mxid)/.test(name)) {
      for (const domain of ["", `; Domain=.${host}`]) document.cookie = `${name}=; Max-Age=0; Path=/${domain}`;
    }
  }
}

export function saveConsent(yes: boolean) {
  const before = readConsent()?.analytics ?? false;
  writeConsent(yes);
  if (yes) loadAnalytics();
  else if (before) stopAnalytics();
}

export function hasConsentAnswer() { return readConsent() != null; }

/** Essential tiers always packed; the analytics tier fills only when allowed. */
function TiffinFigure() {
  return (
    <svg className="tg-consent__tiffin" viewBox="0 0 80 100" aria-hidden focusable="false">
      <path className="tg-consent__handle" d="M8 80 V24 Q8 8 40 8 Q72 8 72 24 V80 M8 80 h6 M72 80 h-6" />
      <g className="tg-consent__tier tg-consent__tier--3">
        <path d="M14 72 V86 A26 6 0 0 0 66 86 V72" />
        <ellipse cx="40" cy="72" rx="26" ry="6" />
      </g>
      <g className="tg-consent__tier tg-consent__tier--2">
        <path d="M14 56 V70 A26 6 0 0 0 66 70 V56" />
        <ellipse cx="40" cy="56" rx="26" ry="6" />
      </g>
      <g className="tg-consent__tier tg-consent__tier--opt">
        <path d="M14 40 V54 A26 6 0 0 0 66 54 V40" />
        <ellipse cx="40" cy="40" rx="26" ry="6" />
        <path className="tg-consent__steam" d="M33 33 q-3 -4 0 -8 M40 32 q-3 -4 0 -8 M47 33 q-3 -4 0 -8" />
      </g>
      <g className="tg-consent__lid">
        <ellipse cx="40" cy="38" rx="27" ry="6.5" />
        <path d="M36 31.5 h8" />
      </g>
    </svg>
  );
}

export function CookieConsent() {
  const path = usePathname() ?? "/";
  const ask = consentCardOn(path);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [details, setDetails] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [reopened, setReopened] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const shown = open && (ask || reopened);
  const slim = !details && !reopened;
  useEffect(() => {
    const root = document.documentElement;
    if (shown) root.dataset.consent = "open";
    else delete root.dataset.consent;
    return () => { delete root.dataset.consent; };
  }, [shown]);

  useEffect(() => {
    const c = readConsent();
    let disarm = () => {};
    if (c) {
      setAnalytics(c.analytics);
      if (c.analytics) loadAnalytics();
    } else if (ask && !snoozed()) {
      let done = false;
      const show = () => {
        if (done) return;
        done = true;
        disarm();
        sessionStore.set(SNOOZE_KEY, "1");
        setOpen(true);
      };
      const onScroll = () => { if (scrollY > innerHeight * ASK_DEPTH) show(); };
      addEventListener("scroll", onScroll, { passive: true });
      addEventListener(MOMENT_EVENT, show);
      // Leaving the public site before the ask shows: never let it pop up on /me or /login.
      disarm = () => {
        removeEventListener("scroll", onScroll);
        removeEventListener(MOMENT_EVENT, show);
      };
    }
    const reopen = () => {
      clearTimeout(timer.current);
      setAnalytics(readConsent()?.analytics ?? false);
      setDetails(true);
      setReopened(true);
      setClosing(false);
      setOpen(true);
    };
    addEventListener(OPEN_EVENT, reopen);
    return () => {
      disarm();
      removeEventListener(OPEN_EVENT, reopen);
      clearTimeout(timer.current);
    };
  }, [ask]);

  const leave = () => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setClosing(true);
    timer.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
      setDetails(false);
    }, reduce ? 0 : EXIT_MS);
  };

  const decide = (yes: boolean) => {
    const before = readConsent()?.analytics ?? false;
    writeConsent(yes);
    if (yes) loadAnalytics();
    else if (before) stopAnalytics();
    setAnalytics(yes);
    leave();
  };

  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    if (!shown || !slim || reopened) return;
    const shownAt = performance.now();
    let start = scrollY;
    const onScroll = () => {
      // Scrolling during the minimum time does not count: the distance is measured from where it ends.
      if (performance.now() - shownAt < MIN_SHOW_MS) { start = scrollY; return; }
      if (Math.abs(scrollY - start) < innerHeight * SNOOZE_SCROLL) return;
      removeEventListener("scroll", onScroll);
      leaveRef.current();
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, [shown, slim, reopened]);

  // Opened unasked, it only shows on public pages; opened from "Cookie settings" it shows anywhere.
  if (!shown) return null;

  return (
    <section
      className="tg-consent"
      role="region"
      aria-label="Cookie choices"
      data-reopened={reopened || undefined}
      data-analytics={analytics || undefined}
      data-closing={closing || undefined}
      data-slim={slim || undefined}
    >
      {slim ? (
        <p className="tg-consent__text">
          <Cookie className="tg-consent__icon" aria-hidden />
          <strong className="tg-consent__q">{question(path)}</strong>{" "}
          <span className="tg-consent__long">Analytics cookies, only if you say yes.</span>{" "}
          <span className="tg-consent__links">
            <button type="button" className="tg-consent__link" onClick={() => setDetails(true)}>Choose</button>
            <span aria-hidden> · </span>
            <Link href="/privacy#s8" className="tg-consent__link">Privacy</Link>
          </span>
        </p>
      ) : (
      <div className="tg-consent__head">
        <TiffinFigure />
        <div className="tg-consent__body">
          <p className="tg-consent__eyebrow">Before we pack your visit</p>
          <h2 className="tg-consent__title">Essentials always come in the box. The extra tier is your call.</h2>
          <p className="tg-consent__text">
            Essential cookies keep you signed in and remember your delivery area. With your OK, Google Analytics and the
            Meta pixel show us which pages and ads help people find their tiffin.{" "}
            <Link href="/privacy#s8">Privacy policy</Link>
          </p>
        </div>
      </div>
      )}
      {details ? (
        <ul className="tg-consent__list">
          <li>
            <div>
              <strong>Essential</strong>
              <span>Sign-in, delivery area, checkout and referral codes. The site needs these to work.</span>
            </div>
            <span className="tg-consent__always">Always packed</span>
          </li>
          <li>
            <label htmlFor="tg-consent-analytics">
              <strong>Analytics and ads</strong>
              <span>Google Analytics and the Meta pixel: which pages you visit and which ads brought you here.</span>
            </label>
            <input
              id="tg-consent-analytics"
              type="checkbox"
              role="switch"
              className="tg-consent__switch"
              checked={analytics}
              onChange={(e) => setAnalytics(e.target.checked)}
            />
          </li>
        </ul>
      ) : null}
      <div className="tg-consent__actions">
        {details ? (
          <button type="button" className="tg-consent__btn tg-consent__btn--primary" onClick={() => decide(analytics)}>Save choices</button>
        ) : slim ? null : (
          <button type="button" className="tg-consent__btn tg-consent__btn--ghost" onClick={() => setDetails(true)}>Choose</button>
        )}
        <button type="button" className="tg-consent__btn" data-act="no" onClick={() => decide(false)}>
          {slim ? <><CircleX aria-hidden />No thanks</> : "Essential only"}
        </button>
        <button type="button" className="tg-consent__btn" data-act="yes" onClick={() => decide(true)}>
          {slim ? <><CircleCheck aria-hidden />Yes, OK</> : "Accept all"}
        </button>
      </div>
    </section>
  );
}

export function CookieSettingsButton({ className, onOpen }: { className?: string; onOpen?: () => void }) {
  return (
    <button type="button" className={className} onClick={() => { onOpen?.(); dispatchEvent(new Event(OPEN_EVENT)); }}>
      Cookie settings
    </button>
  );
}
