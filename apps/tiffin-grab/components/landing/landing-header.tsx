"use client";

import Link from "@/lib/web/link";
import { usePathname } from "@/lib/web/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { BrandMark, BrandWordmark, HealthWordmark } from "@/components/brand-logo";
import { usePublicSession } from "@/lib/auth/public-session";
import { roleLanding } from "@/lib/auth/landing";
import { Role, type RoleValue } from "@foundry/commons";
import { pageOf } from "@/lib/routing/public-pages";
import { CookieSettingsButton } from "@/components/consent/cookie-consent";

const navLink = (path: string) => ({ href: path, label: pageOf(path).label });
const LINKS = ["/menu", "/pricing", "/locations"].map(navLink);
// health. serves these pages itself; /locations and the rest 308 to the apex.
const HEALTH_LINKS = ["/menu", "/pricing"].map(navLink);
const HEALTH_FAQ_LINK = navLink("/faq");

function Roll({ children, className }: { children: string; className?: string }) {
  return (
    <span className={className ? `tg-roll ${className}` : "tg-roll"}>
      <span>{children}</span>
      <span aria-hidden>{children}</span>
    </span>
  );
}

/** `rating` is a server-rendered slot. */
/** Build my tiffin lives in ActionPill, not here. */
export function LandingHeader({ rating, refer = false, site = "tiffin", faq = true, healthHref }: { rating?: ReactNode; refer?: boolean; site?: "tiffin" | "health"; faq?: boolean; healthHref?: string }) {
  const health = site === "health";
  const { data: session, refetch } = usePublicSession();
  // A bfcache restore from app. keeps the pre-sign-in session, so ask again.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) void refetch(); };
    addEventListener("pageshow", onShow);
    return () => removeEventListener("pageshow", onShow);
  }, [refetch]);
  const role = (session?.user as { role?: RoleValue } | undefined)?.role;
  const account = session?.user
    ? { href: roleLanding(role ?? Role.USER), label: session.user.name?.split(" ")[0] ?? "Account" }
    : { href: "/login", label: "Sign in" };
  // Signed in: the order button goes home, not to a fresh order.
  const orderHref = session?.user ? account.href : "/subscribe";
  const path = usePathname();
  const isCurrent = (href: string) => path === href || path.startsWith(`${href}/`);
  const [open, setOpen] = useState(false);
  const barRef = useRef<HTMLElement>(null);
  const linksRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const firstRef = useRef<HTMLAnchorElement>(null);
  const close = () => setOpen(false);

  const moveLens = (target: HTMLElement | null) => {
    const box = linksRef.current;
    if (!box) return;
    const el = target ?? box.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el) { box.style.setProperty("--lens-o", "0"); return; }
    // Clipped, not resized, so it slides without animating layout.
    box.style.setProperty("--lens-l", `${el.offsetLeft}px`);
    box.style.setProperty("--lens-r", `${box.clientWidth - el.offsetLeft - el.offsetWidth}px`);
    box.style.setProperty("--lens-o", "1");
  };
  useLayoutEffect(() => { moveLens(null); }, [path, account.label]);

  useEffect(() => {
    if (!open) return;
    firstRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      menuRef.current?.focus();
    };
    const wide = matchMedia("(min-width: 821px)");
    const onWide = () => wide.matches && setOpen(false);
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      html.style.overflow = prev;
      removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);


  const links = health ? (faq ? [...HEALTH_LINKS, HEALTH_FAQ_LINK] : HEALTH_LINKS) : LINKS;
  const navLinks = refer ? [...links, navLink("/refer"), account] : [...links, account];
  const sheetLinks = refer ? [...links, { href: "/refer", label: "Refer a friend" }, account] : navLinks;

  return (
    <>
      <a href="#main" className="tg-skip">Skip to content</a>
      {open ? <div className="tg-bar-scrim" aria-hidden onClick={close} /> : null}
      <header ref={barRef} className="tg-bar" data-open={open} style={{ viewTransitionName: "site-header" }}>
        <div className="tg-bar__in">
          <Link href="/" className="tg-bar__brand" aria-label={health ? "HealthGrab by TiffinGrab home" : "TiffinGrab home"} onClick={close}>
            {health ? <HealthWordmark className="tg-bar__word" /> : <><BrandMark className="tg-bar__mark" /><BrandWordmark className="tg-bar__word" grabClassName="tg-bar__grab" /></>}
          </Link>
          <div ref={linksRef} className="tg-bar__links" onPointerLeave={() => moveLens(null)} onBlur={() => moveLens(null)}>
            <span className="tg-bar__lens" aria-hidden />
            <nav aria-label="Main" className="contents">
              {navLinks.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  prefetch={l === account ? false : undefined}
                  className="tg-bar__link"
                  aria-current={isCurrent(l.href) ? "page" : undefined}
                  onPointerEnter={(e) => moveLens(e.currentTarget)}
                  onFocus={(e) => moveLens(e.currentTarget)}
                >
                  <Roll>{l.label}</Roll>
                </Link>
              ))}
            </nav>
          </div>
          <div className="tg-bar__end">
            {rating}
            <button ref={menuRef} type="button" className="tg-bar__menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="tg-sheet" onClick={() => setOpen((v) => !v)}>
              <span className="tg-burger" aria-hidden><span /><span /></span>
            </button>
          </div>
        </div>
        {healthHref ? (
          // Plain <a>: HealthGrab is its own host. The separate-kitchen line is a promise, so it stays visible, not in a tooltip.
          <a href={healthHref} className="tg-launch">
            <span className="tg-launch__tag">New</span>
            <span className="tg-launch__text"><strong>We launched healthy meals 🥗</strong> <span className="tg-launch__note">PS: Tiffins and healthy meals are cooked in separate kitchens.</span></span>
            <span className="tg-launch__go">Check it out<ArrowRight aria-hidden className="size-4" strokeWidth={2.25} /></span>
          </a>
        ) : null}
        <div id="tg-sheet" className="tg-sheet" inert={!open}>
          <nav aria-label="Menu" className="tg-sheet__links">
            {sheetLinks.map((l, i) => (
              <Link key={l.href} ref={i === 0 ? firstRef : undefined} href={l.href} prefetch={l === account ? false : undefined} className="tg-sheet__link" aria-current={isCurrent(l.href) ? "page" : undefined} style={{ "--i": i } as CSSProperties} onClick={close}>
                {l.label}
                <ArrowUpRight aria-hidden className="size-6" strokeWidth={2} />
              </Link>
            ))}
          </nav>
          <Link prefetch={false} href={orderHref} className="tg-cta tg-sheet__cta" onClick={close}>{health ? "Start a plan" : "Build my tiffin"}</Link>
          <div className="tg-sheet__foot">
            {health ? null : <Link href="/contact" onClick={close}>{pageOf("/contact").label}</Link>}
            {faq ? <Link href="/faq" onClick={close}>{pageOf("/faq").label}</Link> : null}
            <CookieSettingsButton className="tg-sheet__cookie" onOpen={close} />
          </div>
        </div>
      </header>
    </>
  );
}
