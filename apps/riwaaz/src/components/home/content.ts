import { BLUSH, GOLD, SAND } from "./tokens";

export type Currency = "INR" | "USD";

// Display only until checkout exists: the real rate comes with pricing.
const INR_PER_USD = 84;

export const formatPrice = (inr: number, currency: Currency) =>
  currency === "USD" ? `$${Math.round(inr / INR_PER_USD)}` : `₹${inr.toLocaleString("en-IN")}`;

export const MARQUEE = ["Shaadi", "Diwali", "Rakhi", "Godh bharai", "Birthdays", "Anniversaries", "Corporate"];

export const OCCASIONS = ["Weddings", "Diwali & Rakhi", "Birthdays", "Anniversaries", "Baby & godh bharai", "Corporate"];

export const PRODUCTS = [
  { cat: "Hamper", name: "Shagun Dry Fruit Hamper", price: 2499, bg: SAND },
  { cat: "Flowers", name: "Blush Rose & Rajnigandha", price: 1299, bg: BLUSH },
  { cat: "Favours", name: "Mehendi Potli Favours, set of 10", price: 1899, bg: GOLD },
  { cat: "Festive", name: "Diya & Mithai Box", price: 1799, bg: SAND },
];

export const STEPS = [
  { n: "1", t: "Tell us the occasion", d: "Share your date, budget, colours and how many gifts on WhatsApp." },
  { n: "2", t: "We design it", d: "You get a mood board and a sample photo before we start." },
  { n: "3", t: "Wrapped and shipped", d: "Delivered across India, or shipped to your family abroad." },
];

export const GALLERY = [SAND, BLUSH, GOLD, BLUSH, SAND, GOLD];

export const REVIEWS = [
  { q: "The trousseau trays were the talk of the wedding.", n: "Bride, Delhi" },
  { q: "Sent a Rakhi hamper to London and it arrived perfect.", n: "Customer, Pune" },
  { q: "Our Diwali client hampers looked beautiful.", n: "Corporate client, Mumbai" },
];

export const FAQS = [
  { q: "Do you ship internationally?", a: "Yes. Switch prices to USD in the header; shipping is calculated at checkout." },
  { q: "How do custom orders work?", a: "Message us on WhatsApp with the occasion, budget and date. We reply with ideas and a quote." },
  { q: "How early should I order?", a: "Ready gifts ship in 2–4 days. Trousseau and bulk orders need 2–3 weeks." },
];

export const INSTAGRAM = "https://instagram.com/ribbonsandriwazz";
export const WHATSAPP = "https://wa.me/";
