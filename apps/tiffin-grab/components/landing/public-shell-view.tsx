import Link from "@/lib/web/link";
import type { ReactNode } from "react";
import { BRAND_NAME, BUSINESS_ADDRESS, CONTACT_EMAIL, CONTACT_PHONE, HEALTH_BRAND_NAME, SUPPORT_E164 } from "@/lib/brand";
import { pageOf } from "@/lib/routing/public-pages";
import { LEGAL_ENTITY, ONLINE_ALWAYS } from "@/lib/landing/policy-facts";
import { areaSlug } from "@/lib/landing/areas";
import type { PublicChromeData, PublicFooterData, PublicSite } from "@/lib/landing/public-shell.page-data";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { PageTransition } from "@/components/motion/page-transition";
import { LandingHeader } from "@/components/landing/landing-header";
import { CookieSettingsButton } from "@/components/consent/cookie-consent";
import { LocationPicker } from "@/components/marketing/location-picker";
import { PromoBar } from "@/components/landing/promo-bar";
import { ActionPill } from "@/components/landing/refer/action-pill";
import { EdgeTint } from "@/components/landing/edge-tint";
import { WebMcpTools } from "@/components/landing/web-mcp-tools";

// .customer-app opts in to the customer design system; .tg-light-root pins the light look whatever the visitor's theme.
export function PublicShellView({ site, chrome, rating, footer, children }: { site: PublicSite; chrome: PublicChromeData; rating: ReactNode; footer: ReactNode; children: ReactNode }) {
  const health = site === "health";
  return (
    <div className="tg-light-root">
    <div className="tg-land customer-app">
      <WebMcpTools />
      {chrome.bar ? <PromoBar promo={chrome.bar} /> : null}
      <LandingHeader site={site} faq={chrome.faq || health} refer={chrome.refer} rating={rating} healthHref={health ? undefined : chrome.healthHref} />
      {/* Keyed by path: an unkeyed transition also ran on every Suspense reveal, flashing the page and swallowing taps. */}
      <main id="main"><PageTransition fade="tg-page">{children}</PageTransition></main>
      {footer}
      <LocationPicker />
      <ActionPill label={chrome.pillLabel} refer={chrome.referLine} promo={chrome.dock} health={health} whatsapp={chrome.whatsapp} />
      <EdgeTint />
    </div>
    </div>
  );
}

export function PublicFooterView({ site, faq, zones, showReviews, hours }: { site: PublicSite; faq: boolean } & PublicFooterData) {
  const health = site === "health";
  const { street, area, city, region, postalCode } = BUSINESS_ADDRESS;
  return (
    <footer className="tg-close">
      <div className="tg-wrap tg-close__grid">
        <div className="tg-close__lead">
          {health ? (
            <>
              <h2 className="tg-h2 max-w-[14ch]">Your week, cooked and <span className="c-accent">counted.</span></h2>
              <div><BuildTiffinLink href="/subscribe?mode=healthy" className="tg-cta">Start a plan</BuildTiffinLink></div>
            </>
          ) : (
            <>
              <span className="tg-sticker tg-sticker--tag" aria-hidden>
                <small>proper</small>
                <span>Ghar ka<br />khana</span>
                <small>delivered</small>
              </span>
              <h2 className="tg-h2 max-w-[14ch]">Your first tiffin, your <span className="c-accent">way.</span></h2>
              <div><BuildTiffinLink className="tg-cta">Build my tiffin</BuildTiffinLink></div>
            </>
          )}
        </div>
        <div className="tg-close__cols">
          {/* health. serves Menu, Pricing and FAQ itself; the rest 308 to the apex. */}
          <nav aria-label="Site">
            <strong>{health ? HEALTH_BRAND_NAME : BRAND_NAME}</strong>
            <Link href="/menu">{pageOf("/menu").label}</Link>
            <Link href="/pricing">{pageOf("/pricing").label}</Link>
            {showReviews && !health ? <Link href="/reviews">{pageOf("/reviews").label}</Link> : null}
            {faq || health ? <Link href="/faq">{pageOf("/faq").label}</Link> : null}
            {health ? null : <Link href="/about">{pageOf("/about").label}</Link>}
          </nav>
          <nav aria-label="Help">
            <strong>Help</strong>
            <Link href="/contact">{pageOf("/contact").label}</Link>
            <Link href="/locations">{health ? "Delivery areas" : pageOf("/locations").label}</Link>
            <Link prefetch={false} href="/me/support">Support</Link>
          </nav>
          <nav aria-label="Legal">
            <strong>Legal</strong>
            <Link href="/terms">{pageOf("/terms").label}</Link>
            <Link href="/privacy">{pageOf("/privacy").label}</Link>
            <Link href="/refund-policy">{pageOf("/refund-policy").label}</Link>
            <Link href="/delivery-policy">{pageOf("/delivery-policy").label}</Link>
          </nav>
        </div>
      </div>
      <div className="tg-wrap tg-close__meta">
        <div className="tg-close__contact">
          <strong>Contact us</strong>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          <a href={`tel:+${SUPPORT_E164}`}>{CONTACT_PHONE}</a>
          <address>
            <span>{street}</span>
            <span>{`${area}, ${city}, ${region} ${postalCode}`}</span>
            <span>Canada</span>
          </address>
          {hours ? <p><span>Support hours</span>{hours.split(" · ").map((line) => <span key={line}>{line}</span>)}</p> : null}
          <p><span>Online, 24/7</span><span>{ONLINE_ALWAYS}</span></p>
        </div>
        {zones.length > 0 ? (
          <div className="tg-close__areas">
            <strong>Delivering across the GTA</strong>
            <ul className="tg-close__zones">
              {zones.map((z) => (
                <li key={z}><Link href={`/locations#${areaSlug(z)}`}>{z}</Link></li>
              ))}
            </ul>
            <p className="tg-close__zones-short">{zones.length} delivery areas. <Link href="/locations">See the areas</Link></p>
          </div>
        ) : null}
        <div className="tg-close__legal">
          <span>© {new Date().getFullYear()} {health ? `${HEALTH_BRAND_NAME} by ${BRAND_NAME}` : BRAND_NAME} is operated by {LEGAL_ENTITY}</span>
          <CookieSettingsButton className="tg-close__cookie" />
        </div>
      </div>
      <div className="tg-close__base">
        {/* Drawn by CSS so the watermark is not read as low-contrast text. */}
        <div className="tg-close__mark" aria-hidden data-mark={health ? "healthgrab" : "tiffingrab"} />
        {health ? null : <svg className="tg-sticker tg-sticker--round" viewBox="0 0 200 200" aria-hidden>
          <defs><path id="tg-sticker-ring" d="M100,100 m-72,0 a72,72 0 1,1 144,0 a72,72 0 1,1 -144,0" /></defs>
          <circle cx="100" cy="100" r="96" fill="#FBF4E7" />
          <circle cx="100" cy="100" r="88" fill="#2A5440" />
          <text className="tg-sticker__ring"><textPath href="#tg-sticker-ring" startOffset="0">SMALL BATCHES ✦ HOME‑STYLE ✦ ACROSS THE GTA ✦</textPath></text>
          <image href="/brand/mark.svg" x="62" y="62" width="76" height="76" />
        </svg>}
      </div>
    </footer>
  );
}

// Same wrapper and widths as PageIntro, so nothing shifts when the page lands.
export const dashless = (name: string) => name.replace(/\s+[—–]\s+/g, " · ");

export function PageIntro({ eyebrow, title, lede, children }: { eyebrow?: string; title: ReactNode; lede?: ReactNode; children?: ReactNode }) {
  return (
    <header className="lp-intro">
      {eyebrow ? <span className="lp-kicker">{eyebrow}</span> : null}
      <h1 className="lp-display lp-display--page">{title}</h1>
      {lede ? <p className="lp-lede">{lede}</p> : null}
      {children}
    </header>
  );
}
