import Link from "next/link";
import { SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import type { couponsPageData } from "@/lib/discounts/coupons.page-data";
import { CouponsManager } from "./coupons-manager";

export function CouponsView({ coupons, canEdit, timeZone, now }: Awaited<ReturnType<typeof couponsPageData>>) {
  return (
    <SectionCard
      title="Coupons"
      subtitle="Codes customers type when they book."
      action={
        canEdit ? (
          <Button size="sm" render={<Link href="/dashboard/discounts/coupons/new" />}>New coupon</Button>
        ) : null
      }
    >
      <CouponsManager coupons={coupons} canEdit={canEdit} timeZone={timeZone} now={now} />
    </SectionCard>
  );
}
