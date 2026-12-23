import { useEffect, useState } from "react";
import { type Currency, MARQUEE } from "./content";
import { C, FONT, PAD, RULE } from "./tokens";

export function Marquee() {
  const run = [...MARQUEE, ...MARQUEE, ...MARQUEE, ...MARQUEE];
  return (
    <div
      aria-hidden
      style={{ background: C.sindoor, color: C.onRed, overflow: "hidden", whiteSpace: "nowrap", fontSize: 13, letterSpacing: ".14em", textTransform: "uppercase", padding: "10px 0" }}
    >
      <div className="rr-marquee" style={{ display: "inline-flex", animation: "rr-marquee 40s linear infinite" }}>
        {run.map((word, i) => (
          <span key={i} style={{ padding: "0 22px" }}>
            {word} ✦
          </span>
        ))}
      </div>
    </div>
  );
}

const pill = (on: boolean) => ({
  border: 0,
  borderRadius: 999,
  padding: "6px 14px",
  minHeight: 32,
  cursor: "pointer",
  fontWeight: 700,
  background: on ? C.ink : "transparent",
  color: on ? "var(--paper)" : C.ink,
});

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  const flip = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("rr-theme", next ? "dark" : "light");
  };
  return (
    <button
      onClick={flip}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      style={{ width: 44, height: 44, borderRadius: "50%", border: RULE, background: "transparent", color: C.ink, cursor: "pointer", fontSize: 18 }}
    >
      {dark ? "☀" : "☾"}
    </button>
  );
}

export function Header({ currency, setCurrency, bag }: { currency: Currency; setCurrency: (c: Currency) => void; bag: number }) {
  return (
    <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, padding: `20px ${PAD}`, borderBottom: RULE }}>
      <a href="/" style={{ display: "flex", alignItems: "baseline", gap: 10, textDecoration: "none", color: C.ink, whiteSpace: "nowrap", flexShrink: 0 }}>
        <span style={{ fontFamily: FONT.display, fontSize: 28, letterSpacing: "-.01em" }}>
          Ribbons <span style={{ color: C.sindoor }}>&amp;</span> Riwaaz
        </span>
        <span style={{ fontFamily: FONT.hindi, fontSize: 18, color: C.sindoor }}>रिवाज़</span>
      </a>
      <nav style={{ display: "flex", gap: "clamp(14px, 2vw, 28px)", fontSize: 15, fontWeight: 500, whiteSpace: "nowrap" }}>
        <a className="rr-nav-link" href="#shop">Hampers</a>
        <a className="rr-nav-link" href="#shop">Flowers</a>
        <a className="rr-nav-link" href="#custom">Trousseau</a>
        <a className="rr-nav-link" href="#custom">Corporate</a>
      </nav>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexShrink: 0 }}>
        <ThemeToggle />
        <div style={{ display: "flex", border: RULE, borderRadius: 999, padding: 3 }}>
          <button onClick={() => setCurrency("INR")} style={pill(currency === "INR")}>₹</button>
          <button onClick={() => setCurrency("USD")} style={pill(currency === "USD")}>$</button>
        </div>
        <button className="rr-dark" style={{ display: "flex", alignItems: "center", gap: 8, border: 0, borderRadius: 999, padding: "10px 18px", minHeight: 44, cursor: "pointer", fontWeight: 500 }}>
          Bag
          <span style={{ background: C.marigold, color: C.plum, borderRadius: 999, minWidth: 22, height: 22, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>{bag}</span>
        </button>
      </div>
    </header>
  );
}
