import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/catalog/load", () => ({
  loadCatalogSnapshot: async () => ({
    zones: [
      { name: "Scarborough", active: true },
      { name: "Brampton", active: true },
      { name: "Closed Zone", active: false },
    ],
    standingCutoffHour: 23,
    deliveryCharges: { baseCharge: 0, deliveryStrategies: [{ name: "Frontdoor", active: true, chargeValue: 0 }, { name: "Upstairs", active: true, chargeValue: 1.5 }] },
  }),
}));
// An async server component: a static render cannot await it, so it is stood in for by its filled slot.
vi.mock("@/components/marketing/support-hours-line", () => ({ SupportHoursLine: ({ render }: { render: (line: string) => React.ReactNode }) => render("Mon – Fri 9 am – 6 pm") }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD", timezone: "America/Toronto" }) }));
import { renderToStaticMarkup } from "react-dom/server";
import LegalHub from "../legal/page";
import Terms from "../terms/page";
import Privacy from "../privacy/page";
import Refund from "../refund-policy/page";
import Delivery from "../delivery-policy/page";

describe("legal pages", () => {
  it("hub links every policy", () => {
    const html = renderToStaticMarkup(<LegalHub />);
    for (const href of ["/terms", "/privacy", "/refund-policy", "/delivery-policy"]) expect(html).toContain(`href="${href}"`);
    expect(html).toContain("Quick answers");
  });

  it.each([
    ["terms", Terms, "Terms &amp; conditions", 11, "shared kitchen", "December 4, 2026"],
    ["privacy", Privacy, "Privacy policy", 9, "Privacy Commissioner of Canada", "December 4, 2026"],
    ["refund", Refund, "Refund &amp; return policy", 9, "48 hours before", "December 4, 2026"],
    ["delivery", Delivery, "Delivery policy", 8, "+1 (647) 244-9813", "December 4, 2026"],
  ])("%s renders its title, every numbered section and key wording", async (_n, Page, title, sections, phrase, updated) => {
    const html = renderToStaticMarkup(await (Page as () => Promise<React.ReactElement> | React.ReactElement)());
    expect(html).toContain(title);
    expect(html).toContain(`Updated ${updated}`);
    expect(html).toContain("The short version");
    expect(html).not.toContain("§");
    expect((html.match(/id="s\d+"/g) ?? []).length).toBe(sections);
    expect(html).toContain(phrase);
    // Merchant Center compares the site with the business details: every policy states them.
    expect(html).toContain("130 Westmore Drive, Etobicoke, Toronto, ON M9V 5E2, Canada");
    expect(html).toContain("16123589 Canada Inc.");
    expect(html).toContain("Support hours: ");
    expect(html).toContain("Mon – Fri 9 am – 6 pm");
    if (_n === "delivery") {
      expect(html).toContain("Monday through Friday");
      // The paid extra is named next to "included", and the first delivery follows the real cutoff rule.
      expect(html).toContain("An upstairs drop-off is optional, at $1.50 a delivery.");
      expect(html).toContain("earliest first delivery is the next delivery day");
      expect(html).toContain("before 11 PM Toronto time");
      // No weekend deliveries: weekend tiffins ride with Friday's.
      expect(html).toContain("Friday delivery");
      // areas are the live active zones, sorted, inactive ones left out
      expect(html.indexOf("Brampton")).toBeLessThan(html.indexOf("Scarborough"));
      expect(html).not.toContain("Closed Zone");
    }
    // every key point's "Details" link lands on a section that exists
    for (const [, n] of html.matchAll(/href="#s(\d+)"/g)) expect(html).toContain(`id="s${n}"`);
  });
});
