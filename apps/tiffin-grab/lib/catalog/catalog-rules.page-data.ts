import { and, desc, eq, notInArray } from "drizzle-orm";
import { buildRows } from "@/app/(dashboard)/dashboard/catalog/discounts/build-rows";
import { loadDiscountData } from "@/app/(dashboard)/dashboard/catalog/discounts/load";
import { db } from "@/db/client";
import { coupons } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { requestNow } from "@/lib/dates/request-now";
import { getAppSettings } from "@/lib/settings";

// The catalog's bespoke pages, shared by both apps. The page guard (catalog:read) stays in each app.
const COUPON_LIMIT = 25;

export async function discountsPageData() {
  const showCoupons = await can({ discount: ["read"] });
  const now = requestNow();
  const [{ freqs, durs, sizes, strategies, dtos }, cRows] = await Promise.all([
    loadDiscountData(),
    // Coupon codes need discount:read, as on the coupon pages.
    !showCoupons ? [] : db.select({ publicId: coupons.publicId, code: coupons.code, kind: coupons.kind, valuePct: coupons.valuePct, valueAmount: coupons.valueAmount, active: coupons.active, startsAt: coupons.startsAt, expiresAt: coupons.expiresAt })
      .from(coupons).where(and(eq(coupons.active, true), notInArray(coupons.kind, ["rep_daily", "rep_code"]))).orderBy(desc(coupons.createdAt)).limit(COUPON_LIMIT + 1),
  ]);
  const { currency, maxDiscountPct } = await getAppSettings();
  const rows = buildRows({
    currency,
    discounts: dtos,
    frequencies: freqs,
    durations: durs,
    mealSizes: sizes,
    coupons: cRows.slice(0, COUPON_LIMIT),
    now,
  });
  return {
    maxDiscountPct,
    now,
    rows,
    options: { frequencies: freqs, durations: durs, mealSizes: sizes },
    moreCoupons: cRows.length > COUPON_LIMIT,
    waivers: dtos.filter((d) => d.kind.startsWith("waiver_")),
    strategies,
  };
}
