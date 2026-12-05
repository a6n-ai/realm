import { BRAND_NAME, HEALTH_BRAND_NAME } from "@/lib/brand";
import type { PageText } from "@/lib/landing/meta";

/** Titles and descriptions of the brand pages, shared by both builds. */
export const BRAND_PAGES = {
  about: {
    title: "About TiffinGrab: Home-Style Tiffins Across the GTA",
    description: "TiffinGrab cooks dal, sabzi and roti in small batches every morning and delivers them free across the Greater Toronto Area, Monday to Friday.",
    path: "/about",
  },
  contact: {
    title: "Contact TiffinGrab: Plans, Delivery & Orders",
    description: "Ask about a tiffin plan, your delivery area or an order. Add your postal code and we tell you whether we deliver to you in the Greater Toronto Area.",
    path: "/contact",
  },
  deliveryPolicy: {
    title: `Delivery policy | ${BRAND_NAME}`,
    description: "TiffinGrab's service areas, delivery schedule and windows, failed deliveries, packaging, and food handling.",
    path: "/delivery-policy",
  },
  legal: {
    title: `Policies | ${BRAND_NAME}`,
    description: "TiffinGrab's terms of service, privacy practices, refund rules, and delivery standards for customers in Ontario, Canada.",
    path: "/legal",
  },
  locations: {
    title: `Tiffin Delivery Areas: Brampton to Durham | ${BRAND_NAME}`,
    description: "Tiffin delivery across the GTA: Toronto, Brampton, Mississauga, Markham, Vaughan, Scarborough, Oakville and more. Tap your area on the map for its delivery window.",
    path: "/locations",
  },
  menu: {
    title: `This Week's Tiffin Menu: Dal, Sabzi, Roti | ${BRAND_NAME}`,
    description: "See this week's home-style tiffin menu day by day: sabzi, dal, rice, roti, raita and salad, plus the weekend dish. Subscribers pick their sabzi in the app.",
    path: "/menu",
  },
  privacy: {
    title: `Privacy policy | ${BRAND_NAME}`,
    description: "How TiffinGrab collects, uses, and protects personal information under PIPEDA and Ontario law.",
    path: "/privacy",
  },
  refundPolicy: {
    title: `Refund and return policy | ${BRAND_NAME}`,
    description: "When TiffinGrab refunds trial, weekly, and monthly plans, how to report quality issues, and processing times.",
    path: "/refund-policy",
  },
  reviews: {
    title: "TiffinGrab Reviews: What GTA Customers Say on Google",
    description: "Read real Google reviews of TiffinGrab's home-style tiffins from customers across the Greater Toronto Area.",
    path: "/reviews",
  },
  terms: {
    title: `Terms and conditions | ${BRAND_NAME}`,
    description: "The terms that govern ordering from and subscribing to TiffinGrab in Ontario, Canada.",
    path: "/terms",
  },
} satisfies Record<string, PageText>;

/** HealthGrab's, at the same visitor paths on health.<apex>. */
export const HEALTH_PAGE_TEXT = {
  home: {
    title: `Healthy Meal Plans Delivered | ${HEALTH_BRAND_NAME}`,
    description: "Chef-made meals with the macros counted, delivered once or twice a week and sealed to keep 15 days in the fridge.",
    path: "/",
  },
  menu: {
    title: `This Week's Menu | ${HEALTH_BRAND_NAME}`,
    description: "See this week's HealthGrab menu day by day.",
    path: "/menu",
  },
  pricing: {
    title: `Plans and Pricing | ${HEALTH_BRAND_NAME}`,
    description: "HealthGrab plans: every meal size and its rate per meal.",
    path: "/pricing",
  },
} satisfies Record<string, PageText>;
