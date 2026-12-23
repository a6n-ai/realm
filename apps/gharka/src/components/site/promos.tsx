import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ArrowRight, Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PublicPromo } from "../../lib/promotions/public";
import { CARD } from "../home/parts";

// Staff links are site paths or https URLs (checked on save); a plain anchor handles both.
function PromoLink({ promo, className, onClick, children }: { promo: PublicPromo; className?: string; onClick?: () => void; children: React.ReactNode }) {
  const external = promo.href.startsWith("https://");
  return (
    <a href={promo.href} className={className} onClick={onClick} {...(external ? { target: "_blank", rel: "noopener" } : {})}>
      {children}
    </a>
  );
}

export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  return (
    <button type="button" onClick={copy} aria-label={`Copy code ${code}`} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-dashed border-brand px-4 type-label font-semibold tracking-wide text-brand">
      {code}
      {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      <span className="sr-only" aria-live="polite">{copied ? "Copied" : ""}</span>
    </button>
  );
}

/** Thin strip above the header on every public page. */
export function PromoBar({ promo }: { promo: PublicPromo }) {
  const note = [promo.blurb, promo.endsLabel].filter(Boolean).join(" · ");
  return (
    <PromoLink promo={promo} className="flex min-h-10 items-center justify-center gap-x-3 bg-brand px-4 py-2 text-center type-caption text-cream hover:bg-brand/90 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cream">
      <span className="font-semibold">{promo.badge !== promo.title ? `${promo.badge} · ${promo.title}` : promo.title}</span>
      {note ? <span className="max-sm:hidden opacity-85">{note}</span> : null}
      <span className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline">
        {promo.cta} <ArrowRight aria-hidden className="size-3.5" />
      </span>
    </PromoLink>
  );
}

/** Round sticker on the home hero: the headline. */
export function PromoSticker({ promo, className }: { promo: PublicPromo; className?: string }) {
  return (
    <PromoLink promo={promo} className={cn("grid size-28 rotate-[-10deg] place-items-center rounded-full bg-nonveg p-3 text-center text-cream shadow-card transition-transform hover:rotate-0 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:size-32", className)}>
      <span className="grid gap-0.5">
        <span className="type-label font-bold leading-tight sm:type-title">{promo.badge}</span>
        <span className="type-caption leading-tight opacity-90">{promo.cta}</span>
      </span>
    </PromoLink>
  );
}

function PromoBody({ promo, titleId, onAction }: { promo: PublicPromo; titleId?: string; onAction?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <span className="type-overline font-semibold text-nonveg">{promo.badge !== promo.title ? promo.badge : "Offer running now"}</span>
      <h2 id={titleId} className="type-h3 font-bold text-balance">
        {promo.title}
      </h2>
      {promo.blurb ? <p className="type-body-s text-muted-foreground">{promo.blurb}</p> : null}
      {promo.endsLabel ? <p className="type-caption text-muted-foreground">{promo.endsLabel}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <PromoLink promo={promo} onClick={onAction} className={cn(buttonVariants({ size: "lg" }), "h-11 rounded-full px-6")}>
          {promo.cta}
        </PromoLink>
        {promo.code ? <CopyCode code={promo.code} /> : null}
      </div>
    </div>
  );
}

/** Home page offers row: every live "Offer card" promotion. */
export function OfferCards({ promos }: { promos: PublicPromo[] }) {
  if (promos.length === 0) return null;
  return (
    <section aria-label="Offers" className="pt-14 lg:pt-22">
      <ul className={cn("grid gap-6", promos.length > 1 && "md:grid-cols-2")}>
        {promos.map((p) => (
          <li key={p.id} className={cn(CARD, "flex flex-col overflow-hidden sm:flex-row")}>
            {p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="aspect-video w-full object-cover sm:aspect-auto sm:w-2/5" /> : null}
            <PromoBody promo={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const SEEN_KEY = "gk.promo.popup.seen";
const seen = (id: string) => {
  try {
    return localStorage.getItem(SEEN_KEY) === id;
  } catch {
    return true; // Unreadable storage counts as seen, so it never nags.
  }
};
const markSeen = (id: string) => {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {}
};

/** Once per visitor per promotion: after a few seconds, unless they are already busy with the page. */
export function PromoPopup({ promo }: { promo: PublicPromo }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (seen(promo.id)) return;
    const t = setTimeout(() => {
      const d = ref.current;
      if (!d || d.open || seen(promo.id)) return;
      markSeen(promo.id);
      d.showModal();
    }, 4000);
    // Never interrupt someone already typing or tapping.
    const cancel = () => clearTimeout(t);
    const events = ["pointerdown", "keydown", "pagehide"] as const;
    events.forEach((ev) => addEventListener(ev, cancel, { once: true, passive: true, capture: true }));
    return () => {
      clearTimeout(t);
      events.forEach((ev) => removeEventListener(ev, cancel, { capture: true }));
    };
  }, [promo.id]);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-labelledby="gk-popup-title"
      onClick={(e) => e.target === e.currentTarget && close()}
      className={cn(CARD, "m-auto w-[min(92vw,28rem)] overflow-hidden p-0 text-foreground backdrop:bg-ink/50")}
    >
      <button type="button" aria-label="Close offer" onClick={close} className="absolute top-2 right-2 grid size-11 place-items-center rounded-full bg-card/80 hover:bg-card">
        <X aria-hidden className="size-5" />
      </button>
      {promo.imageUrl ? <img src={promo.imageUrl} alt="" className="aspect-video w-full object-cover" /> : null}
      <PromoBody promo={promo} titleId="gk-popup-title" onAction={close} />
    </dialog>
  );
}
