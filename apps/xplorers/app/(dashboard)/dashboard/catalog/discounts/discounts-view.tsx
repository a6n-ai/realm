import Link from "next/link";
import { PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { DiscountsHeader } from "../../discounts/discounts-header";
import { AllDiscountsTable } from "./all-discounts-table";
import type { AllRow } from "./build-rows";
import { DiscountCapForm } from "./discount-cap-form";

export function DiscountsView({ maxDiscountPct, canEdit, rows }: { maxDiscountPct: number; canEdit: boolean; rows: AllRow[] }) {
  return (
    <PageShell>
      <DiscountsHeader />
      <SectionCard title="Discount cap" subtitle="Discounts and coupons together never take more than this off a booking.">
        <DiscountCapForm value={maxDiscountPct} canEdit={canEdit} />
      </SectionCard>
      <SectionCard
        title="All discounts"
        subtitle="Automatic discounts apply by class; coupons apply when a customer types the code."
        action={
          canEdit ? (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" render={<Link href="/dashboard/discounts/coupons/new" />}>New coupon</Button>
              <Button size="sm" render={<Link href="/dashboard/catalog/discounts/new" />}>New discount</Button>
            </div>
          ) : null
        }
      >
        <AllDiscountsTable rows={rows} canEdit={canEdit} />
      </SectionCard>
    </PageShell>
  );
}
