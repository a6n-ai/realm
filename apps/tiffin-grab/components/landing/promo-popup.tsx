"use client";

import Link from "@/lib/web/link";
import { useEffect, useRef } from "react";
import { Check, Copy, X } from "lucide-react";
import { PROMO_POPUP_SEEN_KEY, type LandingPromo } from "@/lib/landing/promo-types";
import { usePublicSession } from "@/lib/auth/public-session";
import { localStore, sessionStore } from "@foundry/ui/safe-storage";
import { SavingsReceipt } from "@/components/landing/promo/savings-receipt";
import { useCopy } from "@/lib/hooks/use-copy";

export function CopyCode({ code }: { code: string }) {
  const { copied, copy: copyText } = useCopy(1800);
  const copy = () => copyText(code);
  return (
    <button type="button" className="tg-code" onClick={copy} aria-label={`Copy code ${code}`}>
      <span className="tg-code__value">{code}</span>
      {copied ? <Check aria-hidden className="size-4" strokeWidth={2} /> : <Copy aria-hidden className="size-4" strokeWidth={1.75} />}
      <span className="sr-only" aria-live="polite">{copied ? "Copied" : ""}</span>
    </button>
  );
}

/** Staff HTML, sanitized on save, in a script-less sandbox; allow-same-origin only lets this page read the height. */
// Saved promo HTML links Google Fonts; serve the same files from this origin instead.
const GOOGLE_POPPINS = /<link[^>]+fonts\.googleapis\.com\/css2\?family=Poppins[^>]*>/gi;
const FRAME_FONTS = `<style>${[400, 700, 800].map((w) => `@font-face{font-family:Poppins;font-style:normal;font-weight:${w};font-display:swap;src:url(/landing/fonts/poppins-${w}.woff2) format("woff2")}`).join("")}</style>`;

export function PromoHtml({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  // Measure the content: documentElement.scrollHeight never drops below the frame height, and iOS Safari returns stale values.
  const fit = () => {
    const frame = ref.current;
    const doc = frame?.contentDocument;
    const body = doc?.body;
    // A closed dialog lays the frame out at width 0; measure only once it has a width.
    if (!frame || !doc || !body || frame.clientWidth === 0) return;
    const range = doc.createRange();
    range.selectNodeContents(body);
    const cs = doc.defaultView?.getComputedStyle(body);
    const tail = cs ? parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.marginBottom) : 0;
    const h = Math.ceil(range.getBoundingClientRect().bottom + (doc.defaultView?.scrollY ?? 0) + tail);
    // Only write a real change: each write wakes the observers.
    if (h > 0 && Math.abs(h - frame.offsetHeight) >= 1) frame.style.height = `${h}px`;
  };
  // Defer to the next frame: resizing inside the observer callback loops and crashed iPhone Safari.
  const raf = useRef(0);
  const scheduleFit = () => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(fit); };
  // Fonts or images can resize the content later. Observed per load: srcdoc replaces the document.
  const inner = useRef<ResizeObserver | null>(null);
  const onLoad = () => {
    fit();
    const body = ref.current?.contentDocument?.body;
    inner.current?.disconnect();
    if (body) { inner.current = new ResizeObserver(scheduleFit); inner.current.observe(body); }
    ref.current?.contentDocument?.fonts?.ready.then(scheduleFit).catch(() => {});
  };
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    // A server-rendered frame can load before hydration attaches onLoad.
    if (frame.contentDocument?.readyState === "complete") onLoad();
    let width = frame.clientWidth;
    const ro = new ResizeObserver(() => {
      if (frame.clientWidth !== width) { width = frame.clientWidth; scheduleFit(); }
    });
    ro.observe(frame);
    return () => { ro.disconnect(); inner.current?.disconnect(); cancelAnimationFrame(raf.current); };
  }, []);
  return (
    <iframe
      ref={ref}
      className="lp-promo-frame"
      title={title}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={`<base target="_blank">${FRAME_FONTS}${html.replace(GOOGLE_POPPINS, "")}`}
      onLoad={onLoad}
    />
  );
}

// Unreadable storage counts as seen.
const seen = (id: string) => localStore.get(PROMO_POPUP_SEEN_KEY, id) === id;
const markSeen = (id: string) => localStore.set(PROMO_POPUP_SEEN_KEY, id);

const SESSION_KEY = "tg.promo.popup.session";
const seenThisSession = (id: string) => sessionStore.get(SESSION_KEY, id) === id;
const markSession = (id: string) => sessionStore.set(SESSION_KEY, id);

/** Signed in: after 3 s, once per session, unless the visitor interacts first.
 * Signed out: exit intent only, once per promo. */
export function PromoPopup({ promo, fallbackImage }: { promo: LandingPromo; fallbackImage?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { data: session, isPending } = usePublicSession();
  const signedIn = !!session?.user;

  useEffect(() => {
    if (isPending || !signedIn || seenThisSession(promo.id)) return;
    const t = setTimeout(() => {
      const d = ref.current;
      if (!d || d.open || seenThisSession(promo.id)) return;
      markSession(promo.id);
      d.showModal();
      document.documentElement.dataset.popup = "";
    }, 3000);
    // Never interrupt someone already interacting (or land on the cross-host splash).
    const cancel = () => clearTimeout(t);
    const events = ["pointerdown", "keydown", "scroll", "pagehide"] as const;
    events.forEach((ev) => addEventListener(ev, cancel, { once: true, passive: true, capture: true }));
    return () => { clearTimeout(t); events.forEach((ev) => removeEventListener(ev, cancel, { capture: true })); };
  }, [isPending, signedIn, promo.id]);

  useEffect(() => {
    if (isPending || signedIn || seen(promo.id)) return;
    if (!matchMedia("(pointer: fine)").matches) return;
    let armed = false;
    const arm = setTimeout(() => { armed = true; }, 4000);
    const onLeave = (e: MouseEvent) => {
      const d = ref.current;
      if (!armed || e.relatedTarget || e.clientY > 0 || !d || d.open || seen(promo.id)) return;
      markSeen(promo.id);
      d.showModal();
      document.documentElement.dataset.popup = "";
    };
    document.addEventListener("mouseout", onLeave);
    return () => { clearTimeout(arm); document.removeEventListener("mouseout", onLeave); };
  }, [isPending, signedIn, promo.id]);

  const close = () => ref.current?.close();

  return (
    <dialog ref={ref} className="tg-popup" onClose={() => { delete document.documentElement.dataset.popup; }} aria-labelledby="tg-popup-title" onClick={(e) => e.target === e.currentTarget && close()}>
      <PromoPanel promo={promo} fallbackImage={fallbackImage} onClose={close} />
    </dialog>
  );
}

export function PromoPanel({ promo, fallbackImage, onClose, className }: { promo: LandingPromo; fallbackImage?: string; onClose?: () => void; className?: string }) {
  const image = promo.imageUrl || fallbackImage;
  return (
    <div className={className ? `tg-popup__panel ${className}` : "tg-popup__panel"}>
      <button type="button" className="tg-popup__close" aria-label="Close offer" onClick={onClose}>
        <X className="size-5" strokeWidth={1.75} />
      </button>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- staff-supplied URL from any host
        <img className="tg-popup__img" src={image} alt={promo.title} width={1040} height={585} loading="lazy" />
      ) : null}
      <div className="tg-popup__body">
        <span className="tg-popup__eyebrow">Offer running now</span>
        {/* The title labels the dialog, so it stays for screen readers. */}
        {promo.savings ? (
          <>
            <h2 id="tg-popup-title" className="tg-popup__title">{promo.savings.headline} <span className="tg-popup__cond">{promo.savings.condition}</span></h2>
            {promo.blurb ? <p className="tg-popup__blurb">{promo.blurb}</p> : null}
            <SavingsReceipt savings={promo.savings} className="tg-receipt--flat" />
          </>
        ) : (
          <>
            <h2 id="tg-popup-title" className={promo.html ? "sr-only" : "tg-popup__title"}>{promo.title}</h2>
            {promo.html ? <PromoHtml html={promo.html} title={promo.title} /> : promo.blurb ? <p className="tg-popup__blurb">{promo.blurb}</p> : null}
          </>
        )}
        <div className="tg-popup__actions">
          <Link prefetch={false} href={promo.href} className="tg-promo-cta" onClick={onClose}>{promo.cta}</Link>
          {promo.code ? <CopyCode code={promo.code} /> : null}
        </div>
      </div>
    </div>
  );
}
