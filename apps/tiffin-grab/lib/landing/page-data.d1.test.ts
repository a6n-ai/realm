import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import { setSupportHoursD1 } from "@/lib/settings/config.d1";
import { contactPageDataD1 } from "./contact.page-data.d1";
import { deliveryPolicyPageDataD1 } from "./delivery-policy.page-data.d1";
import { faqPageDataD1 } from "./faq.page-data.d1";
import { saveFaqD1 } from "./faqs.service.d1";
import { publicShellDataD1 } from "./public-shell.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("public page data on D1", () => {
  it("loads the shell for both sites from an empty database", async () => {
    const tiffin = await publicShellDataD1(h.db, "tiffin");
    expect(tiffin.currency).toBeTruthy();
    expect(tiffin.chrome.faq).toBe(true);
    expect(tiffin.footer.hours).toBeNull();
    expect(tiffin.rating).toBeNull();
    const health = await publicShellDataD1(h.db, "health");
    expect(health.chrome.faq).toBe(false);
    expect(health.chrome.refer).toBe(false);
  });

  it("puts the support hours line in the footer once hours are set", async () => {
    await setSupportHoursD1(h.db, { days: [null, { open: "09:00", close: "17:00" }, null, null, null, null, null], replyWithinHours: null });
    const { footer } = await publicShellDataD1(h.db, "tiffin");
    expect(footer.hours).toMatch(/9 am/);
  });

  it("answers contact, delivery policy and FAQ pages", async () => {
    expect((await contactPageDataD1(h.db)).defaultCountry).toBeTruthy();
    const policy = await deliveryPolicyPageDataD1(h.db);
    expect(Array.isArray(policy.areas)).toBe(true);
    expect(await faqPageDataD1(h.db, "health", null)).toBeNull();
    await saveFaqD1(h.db, "all", null, { question: "Q", answer: "A", site: "healthgrab" }, null);
    expect((await faqPageDataD1(h.db, "health", null))?.groups[0]?.items).toEqual([{ q: "Q", a: "A" }]);
  });
});

import { loadDetailsD1, loadImagesD1, saveDetailsD1, saveImageD1 } from "@/lib/google/merchant/details-store.d1";
import * as s from "@/db/d1/schema";
import { homeBusinessLdD1, homePageDataD1, homePageTextD1 } from "./home.page-data.d1";
import { pricingPageDataD1, pricingPageTextD1 } from "./pricing.page-data.d1";

describe("home and pricing on D1", () => {
  it("renders the home page from an empty catalog", async () => {
    const data = await homePageDataD1(h.db, null);
    expect(data.menu).toBeNull();
    expect(data.today).toBeNull();
    expect(Array.isArray(data.bento.plans)).toBe(true);
    expect((await homePageTextD1(h.db)).path).toBe("/");
    expect(JSON.parse((await homeBusinessLdD1(h.db)).replace(/^<script[^>]*>|<\/script>$/g, "") || "{}")).toBeTruthy();
  });

  it("renders pricing from an empty catalog", async () => {
    const data = await pricingPageDataD1(h.db);
    expect(data.plans).toEqual([]);
    expect(data.currency).toBeTruthy();
    expect((await pricingPageTextD1(h.db)).path).toBe("/pricing");
  });
});

describe("merchant listing details on D1", () => {
  it("saves and clears a size's photo and attributes without touching its other metadata", async () => {
    const [plan] = await h.db.insert(s.plans).values({ key: "mp1", name: "MP", foodCategory: "tiffin" } as never).returning();
    await h.db.insert(s.mealSizes).values({ key: "ms1", name: "MS", planId: plan!.id, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00", metadata: { keep: 1 } } as never);
    expect(await saveImageD1(h.db, "ms1", "https://x/y.jpg")).toBe(true);
    expect((await loadImagesD1(h.db)).ms1).toBe("https://x/y.jpg");
    expect(await saveDetailsD1(h.db, "ms1", { brand: "B" } as never)).toBe(true);
    expect((await loadDetailsD1(h.db)).ms1).toEqual({ brand: "B" });
    const [row] = await h.db.select({ m: s.mealSizes.metadata }).from(s.mealSizes);
    expect((row!.m as Record<string, unknown>).keep).toBe(1);
    expect(await saveImageD1(h.db, "ms1", null)).toBe(true);
    expect((await loadImagesD1(h.db)).ms1).toBeUndefined();
    expect(await saveDetailsD1(h.db, "ms1", {})).toBe(true);
    expect((await loadDetailsD1(h.db)).ms1).toBeUndefined();
    expect(await saveImageD1(h.db, "nope", "u")).toBe(false);
  });
});

import { aboutPageDataD1 } from "./about.page-data.d1";
import { deliverySectionDataD1 } from "./delivery-section.page-data.d1";
import { locationsPageDataD1 } from "./locations.page-data.d1";
import { menuPageDataD1 } from "./menu-page.page-data.d1";
import { friendPageDataD1, referPageDataD1 } from "./refer.page-data.d1";

describe("menu, about, refer and delivery pages on D1", () => {
  it("renders each from an empty database", async () => {
    const menu = await menuPageDataD1(h.db, null);
    expect(menu.weekStart).toBeNull();
    expect(menu.days).toEqual([]);

    const about = await aboutPageDataD1(h.db);
    expect(about.steps).toHaveLength(4);
    expect(about.origin).toBeTruthy();

    const locations = await locationsPageDataD1(h.db, null);
    expect(locations.areas).toEqual([]);
    expect(Array.isArray(locations.locations)).toBe(true);

    const section = await deliverySectionDataD1(h.db, null);
    expect(section.origin).toBeNull();
    expect(section.areas).toEqual([]);

    const refer = await referPageDataD1(h.db, null);
    expect(refer.offer.on).toBe(false);
    expect(refer.extras.day).toBeNull();
  });

  it("sends an unknown referral code to the general page", async () => {
    const page = await friendPageDataD1(h.db, "NOSUCHCODE");
    expect(page.kind).toBe("general");
    expect(page.share).toBeNull();
  });
});

import { healthHomePageDataD1 } from "./health-home.page-data.d1";
import { healthMenuPageDataD1 } from "./health-menu.page-data.d1";
import { healthPricingPageDataD1 } from "./health-pricing.page-data.d1";
import { reviewsPageDataD1 } from "./reviews.page-data.d1";

describe("health pages and reviews on D1", () => {
  it("render from an empty database and the reviews page does not exist until connected", async () => {
    const home = await healthHomePageDataD1(h.db, null);
    expect(home.dishes).toEqual([]);
    expect(home.perMeal).toBeNull();
    const menu = await healthMenuPageDataD1(h.db, null);
    expect(menu.weekStart).toBeNull();
    expect(menu.meals).toBe(false);
    const pricing = await healthPricingPageDataD1(h.db, null);
    expect(pricing.plans).toEqual([]);
    expect(await reviewsPageDataD1(h.db)).toBeNull();
  });
});

import { sizePageDataD1 } from "./size.page-data.d1";

describe("size page on D1", () => {
  it("has no page for a size that does not exist", async () => {
    expect(await sizePageDataD1(h.db, "nope")).toBeNull();
  });
});
