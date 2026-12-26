import { readdirSync, readFileSync } from "node:fs";
import { navigationDefaults } from "@foundry/navigation/router";
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";
import { getRouter } from "../router";
import { linkPreload } from "@/lib/web/link";

vi.mock("../routeTree.gen", async () => ({ routeTree: (await import("@tanstack/react-router")).createRootRoute() }));

// A hover runs the loader. These must not run until a real visit.
const NOT_PRELOADED: Record<string, string[]> = {
  "hover would act for the visitor": ["_funnel/unsubscribe"],
  "sets cookies; Google Places": ["_funnel/subscribe"],
  "Google Places": ["_site", "_site/about", "_site/index", "_site/locations", "_site/pricing/index", "_site/reviews", "dashboard/settings/google-reviews"],
  "calls Stripe; can write the customer id": ["_funnel/checkout", "me/account", "me/pay/$paymentId", "me/renew"],
  "settles or expires Stripe payments": ["me/index", "me/wallet", "dashboard/orders/index", "dashboard/orders/$id", "dashboard/payments/stripe"],
  "fills meal picks under an order lock": ["dashboard/index", "dashboard/analytics/overview", "dashboard/analytics/profitability", "dashboard/dispatch/drivers", "dashboard/labels/index"],
  "OptimoRoute API; fills meal picks": ["dashboard/dispatch/index"],
  "inserts a file access key per attachment": ["me/support/$id", "dashboard/tickets/$id", "dashboard/payments/all", "dashboard/payments/requests", "dashboard/customers/$id/orders"],
  "creates a referral code": ["me/refer"],
  "syncs contact lists": ["dashboard/notifications/campaigns/$id"],
  "seeds a campaign or the payment catalog": ["dashboard/notifications/templates/index", "dashboard/settings/payments/index", "dashboard/settings/payments/$methodId"],
  "refreshes and stores OAuth tokens": ["dashboard/settings/clover"],
  "calls the Google Merchant API": ["dashboard/settings/google-merchant"],
  "calls the Stripe API": ["dashboard/settings/payments/stripe"],
};

// Loaders checked to only read. Add a route here only after reading everything its loader calls.
const READ_ONLY = `
  _auth/login _auth/magic-link _auth/no-access _auth/set-password
  _funnel
  _funnel/activate/$deploymentId
  _site/$ _site/contact _site/delivery-policy _site/faq _site/legal _site/menu _site/pricing/$size _site/privacy _site/refer/$code _site/refer/index
  _site/refund-policy _site/terms
  dashboard/account/contact dashboard/account/profile dashboard/account/route dashboard/account/security dashboard/analytics/complaints
  dashboard/analytics/customers dashboard/analytics/employees dashboard/analytics/leads dashboard/analytics/operations dashboard/analytics/products
  dashboard/analytics/revenue dashboard/analytics/route dashboard/catalog/$resource dashboard/catalog/delivery-frequencies dashboard/catalog/discounts
  dashboard/catalog/dishes dashboard/catalog/index dashboard/catalog/meal-rules dashboard/catalog/meal-sizes dashboard/catalog/swaps
  dashboard/customer-groups/$id dashboard/customer-groups/index dashboard/customers/$id/activity dashboard/customers/$id/addresses
  dashboard/customers/$id/index dashboard/customers/$id/referrals dashboard/customers/$id/renewals dashboard/customers/$id/route
  dashboard/customers/$id/wallet dashboard/customers/index dashboard/delivery/charges dashboard/design/index dashboard/design/stats
  dashboard/discounts/coupons dashboard/discounts/kinds dashboard/discounts/logs dashboard/discounts/rep-allowance dashboard/discounts/staff-codes
  dashboard/go/$id dashboard/inquiries/$id dashboard/inquiries/import dashboard/inquiries/index dashboard/inquiries/renewals/$id dashboard/menus/$week
  dashboard/menus/index dashboard/notifications/analytics dashboard/notifications/campaigns/index dashboard/notifications/campaigns/new dashboard/notifications/contact-lists/$id
  dashboard/notifications/contact-lists/import dashboard/notifications/contact-lists/index dashboard/notifications/logs/activity
  dashboard/notifications/logs/index dashboard/notifications/templates/$event dashboard/notifications/unsubscribed dashboard/organization/overview
  dashboard/organization/people/$id dashboard/organization/people/index dashboard/organization/roles dashboard/organization/route
  dashboard/organization/settings/$id dashboard/organization/settings/index dashboard/payments/ledger dashboard/payments/logs
  dashboard/renewals/customers/$id dashboard/renewals/index dashboard/route dashboard/settings/costing dashboard/settings/cutoff dashboard/settings/email-tracking/advanced
  dashboard/settings/email-tracking/index dashboard/settings/email-tracking/tracked dashboard/settings/general dashboard/settings/google-analytics
  dashboard/settings/caravan dashboard/settings/google dashboard/settings/holidays/$id dashboard/settings/holidays/index dashboard/settings/index
  dashboard/settings/integrations/index dashboard/settings/lead-sources dashboard/settings/logs/customers dashboard/settings/logs/index
  dashboard/settings/logs/route dashboard/settings/meal-types dashboard/settings/meta-pixel dashboard/settings/optimoroute
  dashboard/settings/owner-assignment dashboard/settings/payments/add dashboard/settings/payments/checkout-rules dashboard/settings/promotions/$id
  dashboard/settings/promotions/index dashboard/settings/public-website/faq dashboard/settings/public-website/index
  dashboard/settings/scheduled-jobs/$job dashboard/settings/scheduled-jobs/index dashboard/settings/whatsapp dashboard/tickets/index dashboard/wallet/balances dashboard/wallet/give
  dashboard/wallet/ledger dashboard/wallet/referrals dashboard/wallet/settings
  me/menu me/route me/support/index me/support/new
`.trim().split(/\s+/);

const dir = new URL("../routes/", import.meta.url);
const routes = readdirSync(dir, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => ({ name: f.slice(0, -".tsx".length), source: readFileSync(new URL(f, dir), "utf8") }))
  .filter((r) => /^\s*loader\s*[:,(]/m.test(r.source));
const names = (list: typeof routes) => list.map((r) => r.name).sort();
const off = (r: (typeof routes)[number]) => /^\s*preload: false,/m.test(r.source);

describe("preload on intent", () => {
  it("has every route with a loader classified: new ones must be added to one list", () => {
    expect(names(routes)).toEqual([...Object.values(NOT_PRELOADED).flat(), ...READ_ONLY].sort());
  });
  it("turns preload off on exactly the routes whose loader writes, charges or calls out", () => {
    expect(names(routes.filter(off))).toEqual(Object.values(NOT_PRELOADED).flat().sort());
  });
  it("is on for the router", () => {
    expect(getRouter().options).toMatchObject({ defaultPreload: "intent", defaultPreloadStaleTime: navigationDefaults.defaultPreloadStaleTime });
  });
  it("skips a preload: false loader on hover and still runs it on the visit", async () => {
    const loader = vi.fn(() => "data");
    const root = createRootRoute();
    const home = createRoute({ getParentRoute: () => root, path: "/" });
    const page = createRoute({ getParentRoute: () => root, path: "/page", preload: false, loader });
    const router = createRouter({ routeTree: root.addChildren([home, page]), history: createMemoryHistory(), isServer: false, origin: "http://localhost" });
    await router.load();
    await router.preloadRoute({ to: "/page" as never });
    expect(loader).not.toHaveBeenCalled();
    await router.navigate({ to: "/page" as never });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(router.state.matches.at(-1)!.loaderData).toBe("data");
  });
});

describe("next/link shim", () => {
  it("keeps the router default for a link the host serves", () => {
    expect(linkPreload(undefined, "/dashboard/orders", "app.tiffingrab.ca")).toBeUndefined();
    expect(linkPreload(null, "/faq", "tiffingrab.ca")).toBeUndefined();
    expect(linkPreload(true, "/faq", "tiffingrab.ca")).toBeUndefined();
    expect(linkPreload(undefined, "/me", "localhost")).toBeUndefined();
    expect(linkPreload(undefined, "/me", null)).toBeUndefined();
  });
  it("does not preload for prefetch={false}", () => {
    expect(linkPreload(false, "/dashboard/orders", "app.tiffingrab.ca")).toBe(false);
  });
  it("does not preload a page the apex redirects to app.: that click loads it in full", () => {
    expect(linkPreload(undefined, "/me", "tiffingrab.ca")).toBe(false);
  });
});
