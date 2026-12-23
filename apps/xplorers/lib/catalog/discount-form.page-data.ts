import type { DiscountFormValues } from "@/app/(dashboard)/dashboard/catalog/discounts/discount-form";
import { EMPTY_DISCOUNT } from "@/app/(dashboard)/dashboard/catalog/discounts/discount-form";
import { discountsService } from "@/lib/services/discounts.service";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { toZonedLocal } from "@/lib/sessions/timezone";
import { notFound } from "@/lib/web/navigation";

export async function newDiscountPageData() {
  const [classes, timeZone] = await Promise.all([studioSessionsService.listClassOptions(), studioSessionsService.timezone()]);
  return { classes, timeZone };
}

export async function editDiscountPageData(id: string) {
  const [rows, classes, timeZone] = await Promise.all([
    discountsService.listAll(),
    studioSessionsService.listClassOptions(),
    studioSessionsService.timezone(),
  ]);
  const row = rows.find((r) => r.publicId === id);
  if (!row) notFound();
  const local = (ms: number | null) => (ms == null ? "" : toZonedLocal(new Date(ms), timeZone));
  const initial: DiscountFormValues = {
    ...EMPTY_DISCOUNT,
    name: row.name,
    scope: row.scope,
    category: row.category ?? EMPTY_DISCOUNT.category,
    sessionPublicId: row.sessionPublicId ?? "",
    valueKind: row.percentOff != null ? "percent" : "amount",
    value: String(Number(row.percentOff ?? row.amountOff ?? 0)),
    minSubtotal: row.minSubtotal == null ? "" : String(Number(row.minSubtotal)),
    startsAt: local(row.startsAt),
    endsAt: local(row.endsAt),
    stackable: row.stackable,
    active: row.active,
  };
  return { title: row.name, publicId: row.publicId, initial, classes, timeZone };
}
