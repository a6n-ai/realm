import { useState } from "react";
import type { Currency } from "./content";
import { Header, Marquee } from "./header";
import { Custom, Faq, Footer, Hero, Occasions, Reviews, Shop, Story, Studio } from "./sections";

export function Home() {
  const [currency, setCurrency] = useState<Currency>("INR");
  const [bag, setBag] = useState(0);
  return (
    <div style={{ minHeight: "100vh", overflow: "hidden" }}>
      <Marquee />
      <Header currency={currency} setCurrency={setCurrency} bag={bag} />
      <main>
        <Hero />
        <Occasions />
        <Shop currency={currency} onAdd={() => setBag((n) => n + 1)} />
        <Custom />
        <Story />
        <Studio />
        <Reviews />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
