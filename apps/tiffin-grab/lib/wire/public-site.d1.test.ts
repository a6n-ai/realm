import { beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";

vi.mock("@/lib/web/headers", () => ({ headers: async () => new Headers({ "x-realm-org-id": "" }) }));

import { loadPublic, loadSiteFacts, reviewsConnected, loadFaqGroups, healthFaqsExist } from "./public-site.d1";

beforeAll(async () => {
  bindDbForTests((await openD1()).db);
});

describe("public discovery facade on D1", () => {
  it("answers every public endpoint from an empty database", async () => {
    expect(await loadSiteFacts()).toBeTruthy();
    expect(await reviewsConnected("tiffingrab")).toBe(false);
    expect(await healthFaqsExist()).toBe(false);
    expect(Array.isArray(await loadFaqGroups(null, "tiffingrab"))).toBe(true);
    for (const k of ["plans", "delivery", "promotions", "menu", "referral", "faq", "contact"] as const) {
      expect(await loadPublic[k]()).toBeTruthy();
    }
  });

  it("says a postal code is not served when no zone covers it", async () => {
    const res = (await loadPublic.check("M5V2T6")) as { serviceable?: boolean; deliverable?: boolean };
    expect(Object.values(res).includes(false) || res.serviceable === false).toBe(true);
  });
});
