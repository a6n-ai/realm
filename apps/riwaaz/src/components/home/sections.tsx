import { type FormEvent, useState } from "react";
import { submitEnquiryFn } from "../../lib/enquiries/enquiries.fns";
import { type Currency, FAQS, formatPrice, GALLERY, INSTAGRAM, OCCASIONS, PRODUCTS, REVIEWS, STEPS, WHATSAPP } from "./content";
import { BLUSH, C, FONT, GIFT_TAG, PAD, RULE, SAND, SECTION_PAD } from "./tokens";

const kicker = { fontSize: 13, letterSpacing: ".18em", textTransform: "uppercase", fontWeight: 700 } as const;
const h2 = (size: string) => ({ fontFamily: FONT.display, fontWeight: 400, fontSize: size, margin: 0, lineHeight: 1 }) as const;
const cta = { padding: "16px 26px", borderRadius: 999, fontWeight: 700, minHeight: 44, display: "inline-flex", alignItems: "center", cursor: "pointer" } as const;
const auto = (min: number) => `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`;

export function Hero() {
  return (
    <section style={{ position: "relative", display: "grid", gridTemplateColumns: auto(460), gap: 48, padding: `clamp(40px, 6vw, 88px) ${PAD}`, alignItems: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 28, position: "relative", zIndex: 1 }}>
        <span style={{ ...kicker, color: C.sindoor }}>Hand-wrapped gifting · India &amp; worldwide</span>
        <h1 style={{ fontFamily: FONT.display, fontWeight: 400, fontSize: "clamp(52px, 7.4vw, 112px)", lineHeight: 0.94, letterSpacing: "-.025em", margin: 0, textWrap: "balance" }}>
          Every riwaaz deserves a <em style={{ fontStyle: "italic", color: C.sindoor }}>ribbon.</em>
        </h1>
        <p style={{ fontSize: 19, lineHeight: 1.55, margin: 0, maxWidth: "44ch" }}>
          Hampers, bouquets, trousseau trays and return favours, tied by hand for shaadis, festivals and every small celebration in between.
        </p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <a className="rr-primary" href="#shop" style={cta}>Shop ready gifts →</a>
          <a className="rr-outline" href="#custom" style={cta}>Plan a custom order</a>
        </div>
      </div>
      <div style={{ position: "relative", justifySelf: "center", width: "min(100%, 440px)" }}>
        <div style={{ position: "absolute", inset: "-28px -28px auto auto", width: 160, height: 160, borderRadius: "50%", background: `radial-gradient(${C.marigold} 2.5px, transparent 3px) 0 0 / 14px 14px` }} />
        <div style={{ position: "relative", aspectRatio: "3 / 4", background: SAND, clipPath: "polygon(22% 0, 78% 0, 100% 14%, 100% 100%, 0 100%, 0 14%)", display: "flex", alignItems: "flex-end", padding: 24, fontSize: 13, color: C.muted, fontFamily: FONT.mono }}>
          hero photo · signature hamper
        </div>
        <div style={{ position: "absolute", top: "5%", left: "50%", transform: "translateX(-50%)", width: 22, height: 22, borderRadius: "50%", background: C.paper, border: RULE }} />
        <div style={{ position: "absolute", bottom: "18%", left: "-12%", right: "-12%", background: C.marigold, color: C.plum, transform: "rotate(-6deg)", padding: "12px 0", textAlign: "center", fontFamily: FONT.display, fontSize: 22 }}>
          Shaadi season, wrapped.
        </div>
      </div>
    </section>
  );
}

export function Occasions() {
  return (
    <section style={{ background: C.ink, color: C.paper, padding: `clamp(48px, 6vw, 80px) ${PAD}`, display: "flex", flexDirection: "column", gap: 32 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 20, flexWrap: "wrap" }}>
        <h2 style={h2("clamp(36px, 4.5vw, 60px)")}>What are we celebrating?</h2>
        <span style={{ fontFamily: FONT.hindi, fontSize: 22, color: C.marigold }}>हर मौके का तोहफ़ा</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: auto(220), borderTop: `1.5px solid ${C.muted}` }}>
        {OCCASIONS.map((t, i) => (
          <a key={t} className="rr-occasion" href="#shop" style={{ display: "flex", alignItems: "baseline", gap: 16, padding: "24px 8px", borderBottom: `1.5px solid ${C.muted}` }}>
            <span style={{ fontSize: 13, fontFamily: FONT.mono, color: C.marigold }}>{String(i + 1).padStart(2, "0")}</span>
            <span style={{ fontFamily: FONT.display, fontSize: 28 }}>{t}</span>
          </a>
        ))}
      </div>
    </section>
  );
}

export function Shop({ currency, onAdd }: { currency: Currency; onAdd: () => void }) {
  return (
    <section id="shop" style={{ padding: SECTION_PAD, display: "flex", flexDirection: "column", gap: 36 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 20, flexWrap: "wrap" }}>
        <h2 style={h2("clamp(36px, 4.5vw, 60px)")}>Ready to send</h2>
        <a href="#shop" style={{ fontWeight: 700, whiteSpace: "nowrap" }}>See all gifts →</a>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: auto(200), gap: 28 }}>
        {PRODUCTS.map((p) => (
          <div key={p.name} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ position: "relative", aspectRatio: "4 / 5", background: p.bg, clipPath: GIFT_TAG }}>
              <div style={{ position: "absolute", top: "4%", left: "50%", transform: "translateX(-50%)", width: 16, height: 16, borderRadius: "50%", background: C.paper }} />
              <span style={{ position: "absolute", left: 16, bottom: 16, background: C.paper, fontSize: 12, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", padding: "6px 10px", borderRadius: 999 }}>{p.cat}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
              <span style={{ fontFamily: FONT.display, fontSize: 21, lineHeight: 1.15 }}>{p.name}</span>
              <span style={{ fontWeight: 700, fontSize: 17, whiteSpace: "nowrap" }}>{formatPrice(p.price, currency)}</span>
            </div>
            <button className="rr-outline" onClick={onAdd} style={{ alignSelf: "flex-start", borderRadius: 999, padding: "10px 18px", minHeight: 44, fontWeight: 700, cursor: "pointer" }}>
              Add to bag +
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Custom() {
  return (
    <section id="custom" style={{ background: C.marigold, color: C.plum, padding: SECTION_PAD, display: "grid", gridTemplateColumns: auto(420), gap: 48, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <span style={kicker}>Made to order</span>
        <h2 style={{ ...h2("clamp(40px, 5vw, 72px)"), lineHeight: 0.98, letterSpacing: "-.02em" }}>Trousseau trays, favours and corporate hampers, designed with you.</h2>
        <a className="rr-dark" href={WHATSAPP} style={{ ...cta, alignSelf: "flex-start", color: "var(--paper)" }}>Chat on WhatsApp →</a>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {STEPS.map((s) => (
          <div key={s.n} style={{ display: "grid", gridTemplateColumns: "64px 1fr", gap: 16, padding: "24px 0", borderTop: `1.5px solid ${C.plum}` }}>
            <span style={{ fontFamily: FONT.display, fontSize: 40, lineHeight: 1 }}>{s.n}</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <strong style={{ fontSize: 20 }}>{s.t}</strong>
              <span style={{ lineHeight: 1.5, fontSize: 16 }}>{s.d}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Story() {
  return (
    <section style={{ padding: SECTION_PAD, display: "grid", gridTemplateColumns: auto(420), gap: 56, alignItems: "center" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, maxWidth: 520, width: "100%" }}>
        <div style={{ aspectRatio: "3 / 4", background: SAND, borderRadius: "999px 999px 0 0" }} />
        <div style={{ aspectRatio: "3 / 4", background: BLUSH, marginTop: 64, borderRadius: "999px 999px 0 0" }} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: "52ch" }}>
        <span style={{ fontFamily: FONT.hindi, fontSize: 26, color: C.sindoor }}>हमारी कहानी</span>
        <h2 style={h2("clamp(36px, 4.5vw, 56px)")}>It started with a family wedding.</h2>
        <p style={{ margin: 0, lineHeight: 1.65, fontSize: 18 }}>
          Ribbons &amp; Riwaaz grew out of packing trousseau for the people we love. Every gift is still wrapped by hand, with the colours, rituals and small details that make Indian gifting feel personal.
        </p>
      </div>
    </section>
  );
}

export function Studio() {
  return (
    <section style={{ padding: `0 ${PAD} clamp(56px, 7vw, 96px)`, display: "flex", flexDirection: "column", gap: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", gap: 20, flexWrap: "wrap" }}>
        <h2 style={h2("clamp(32px, 4vw, 48px)")}>From the studio</h2>
        <a href={INSTAGRAM} style={{ fontWeight: 700 }}>@ribbonsandriwazz →</a>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(max(100px, calc(16.66% - 10px)), 1fr))", gap: 12 }}>
        {GALLERY.map((bg, i) => (
          <div key={i} style={{ aspectRatio: "1", background: bg }} />
        ))}
      </div>
    </section>
  );
}

export function Reviews() {
  const [i, setI] = useState(0);
  const review = REVIEWS[i];
  const step = (d: number) => setI((n) => (n + d + REVIEWS.length) % REVIEWS.length);
  const arrow = { width: 48, height: 48, borderRadius: "50%", cursor: "pointer", fontSize: 18 } as const;
  return (
    <section style={{ background: C.blush, padding: SECTION_PAD, display: "flex", flexDirection: "column", gap: 28 }}>
      <span aria-hidden style={{ fontFamily: FONT.display, fontSize: 120, lineHeight: 0.6, color: C.sindoor, height: 48 }}>“</span>
      <p style={{ fontFamily: FONT.display, fontSize: "clamp(28px, 3.6vw, 48px)", lineHeight: 1.15, margin: 0, maxWidth: "24ch", textWrap: "balance" }}>{review.q}</p>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", maxWidth: 900 }}>
        <span style={{ fontWeight: 700 }}>{review.n}</span>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="rr-outline" onClick={() => step(-1)} aria-label="Previous review" style={arrow}>←</button>
          <button className="rr-outline" onClick={() => step(1)} aria-label="Next review" style={arrow}>→</button>
        </div>
      </div>
    </section>
  );
}

const field = { background: "transparent", border: 0, borderBottom: `1.5px solid ${C.marigold}`, color: C.paper, padding: "10px 0", fontSize: 17, outline: "none", minHeight: 44 } as const;

function ContactForm() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as { name: string; contact: string; occasion: string; website?: string };
    setState("sending");
    try {
      await submitEnquiryFn({ data });
      form.reset();
      setState("sent");
    } catch {
      setState("error");
    }
  };
  const label = { sending: "Sending…", sent: "Sent. We’ll reply soon", error: "Could not send. Try again →", idle: "Send message →" }[state];
  return (
    <form onSubmit={submit} style={{ background: C.ink, color: C.paper, padding: "clamp(28px, 4vw, 48px)", display: "flex", flexDirection: "column", gap: 18, clipPath: "polygon(8% 0, 92% 0, 100% 6%, 100% 100%, 0 100%, 0 6%)" }}>
      <h2 style={{ ...h2("36px"), margin: "12px 0 0" }}>Write to us</h2>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>Name<input name="name" autoComplete="name" required maxLength={120} style={field} /></label>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>Phone or email<input name="contact" autoComplete="email" required minLength={3} maxLength={160} style={field} /></label>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>What's the occasion?<textarea name="occasion" rows={3} required maxLength={2000} style={{ ...field, resize: "vertical" }} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
      <button className="rr-gold" type="submit" disabled={state === "sending"} style={{ alignSelf: "flex-start", border: 0, borderRadius: 999, padding: "14px 24px", minHeight: 44, fontWeight: 700, cursor: "pointer" }}>
        {label}
      </button>
    </form>
  );
}

export function Faq() {
  return (
    <section id="faq" style={{ padding: SECTION_PAD, display: "grid", gridTemplateColumns: auto(420), gap: 56 }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <h2 style={{ ...h2("clamp(32px, 4vw, 48px)"), margin: "0 0 24px" }}>Good to know</h2>
        {FAQS.map((f) => (
          <details key={f.q} style={{ borderTop: RULE, padding: "20px 0" }}>
            <summary style={{ fontWeight: 700, fontSize: 18, cursor: "pointer" }}>{f.q}</summary>
            <p style={{ margin: "12px 0 0", lineHeight: 1.6 }}>{f.a}</p>
          </details>
        ))}
      </div>
      <ContactForm />
    </section>
  );
}

export function Footer() {
  const link = { color: C.onRed } as const;
  return (
    <footer style={{ background: C.sindoor, color: C.onRed, padding: `48px ${PAD}`, display: "flex", justifyContent: "space-between", alignItems: "end", gap: 24, flexWrap: "wrap" }}>
      <span style={{ fontFamily: FONT.display, fontSize: "clamp(40px, 6vw, 88px)", lineHeight: 0.9 }}>Ribbons &amp; Riwaaz</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 15 }}>
        <a href={INSTAGRAM} style={link}>Instagram</a>
        <a href={WHATSAPP} style={link}>WhatsApp</a>
        <span>Shipping across India &amp; worldwide</span>
      </div>
    </footer>
  );
}
