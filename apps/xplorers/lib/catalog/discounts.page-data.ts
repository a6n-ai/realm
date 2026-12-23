import { getDiscountSettings } from "@/lib/services/app-settings.service";
import { couponsService, discountsService } from "@/lib/services/discounts.service";
import { canEditDiscounts } from "@/lib/discounts/can-edit";
import { buildRows } from "@/app/(dashboard)/dashboard/catalog/discounts/build-rows";

export async function discountsPageData() {
  const [{ maxDiscountPct }, canEdit, discountRows, couponRows] = await Promise.all([
    getDiscountSettings(),
    canEditDiscounts(),
    discountsService.listAll(),
    couponsService.listAll(),
  ]);
  return { maxDiscountPct, canEdit, rows: buildRows({ now: Date.now(), discounts: discountRows, coupons: couponRows }) };
}
