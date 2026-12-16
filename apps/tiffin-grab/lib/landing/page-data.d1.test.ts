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
    await saveFaqD1(h.db, null, { question: "Q", answer: "A", site: "healthgrab" }, null);
    expect((await faqPageDataD1(h.db, "health", null))?.groups[0]?.items).toEqual([{ q: "Q", a: "A" }]);
  });
});
