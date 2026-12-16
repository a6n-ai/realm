import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { loadLandingPromosD1 } from "@/lib/landing/promos.d1";
import { assertLinkableCouponD1, createPromotionD1, listAllPromotionsD1, listLivePromotionsD1, retirePromotionD1, updatePromotionD1 } from "../promotions.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const NOW = Date.parse("2031-03-10T12:00:00Z");
const coupon = async (over: Record<string, unknown>) =>
  (await h.db.insert(s.coupons).values({ kind: "fixed", name: "T", valueAmount: "10.00", ...over } as never).returning())[0]!;

describe("promotions on D1", () => {
  it("lists only live promotions, strongest first, and hides one whose code can no longer be redeemed", async () => {
    await coupon({ code: "GOODCODE" });
    await coupon({ code: "SPENT", maxRedemptions: 1, redemptionCount: 1 });
    await coupon({ code: "OFFCODE", active: false });
    const mk = (title: string, over: Record<string, unknown> = {}) => createPromotionD1(h.db, { title, placements: ["sticker"], ...over } as never, null);
    const strong = await mk("Strong", { priority: 5 });
    await mk("Weak", { priority: 1 });
    await mk("Linked ok", { couponCode: "goodcode", priority: 3 });
    await mk("Linked spent", { couponCode: "SPENT", priority: 9 });
    await mk("Linked off", { couponCode: "OFFCODE", priority: 9 });
    await mk("Future", { startsAt: NOW + 1000 });
    await mk("Past", { endsAt: NOW - 1000 });
    await mk("Switched off", { active: false });
    await mk("Other site", { site: "healthgrab" });

    expect((await listLivePromotionsD1(h.db, "tiffingrab", NOW)).map((p) => p.title)).toEqual(["Strong", "Linked ok", "Weak"]);
    expect((await listAllPromotionsD1(h.db, "tiffingrab")).length).toBe(8);

    await retirePromotionD1(h.db, strong.publicId, null);
    expect((await listLivePromotionsD1(h.db, "tiffingrab", NOW))[0]?.title).toBe("Linked ok");
    await expect(updatePromotionD1(h.db, "prm_missing", { title: "x" }, null)).rejects.toThrow(/not found/i);
  });

  it("only links a real public coupon that outlasts the promotion", async () => {
    await coupon({ code: "REPONLY", kind: "rep_code" });
    await coupon({ code: "ENDS", expiresAt: NOW + 86_400_000 });
    expect(await assertLinkableCouponD1(h.db, " goodcode ")).toBe("GOODCODE");
    await expect(assertLinkableCouponD1(h.db, "REPONLY")).rejects.toThrow(/not an active public coupon/);
    await expect(assertLinkableCouponD1(h.db, "NOPE")).rejects.toThrow(/not an active public coupon/);
    await expect(assertLinkableCouponD1(h.db, "ENDS", null)).rejects.toThrow(/end the promotion by then/);
    expect(await assertLinkableCouponD1(h.db, "ENDS", NOW + 1000)).toBe("ENDS");
  });

  it("builds the landing slots from live promotions and falls back to the strongest coupon as the sticker", async () => {
    const promos = await loadLandingPromosD1(h.db, "tiffingrab");
    expect(promos.sticker).not.toBeNull();
    expect(Array.isArray(promos.sections)).toBe(true);
  });
});
