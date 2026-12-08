import { Suspense } from "react";
import { requirePagePermission } from "@/lib/auth/guards";
import { discountsPageData } from "@/lib/catalog/catalog-rules.page-data";
import { getAppSettings } from "@/lib/settings";
import { AllDiscountsSkeleton } from "./all-discounts-table";
import { DiscountCapForm, DiscountCapSkeleton } from "./discount-cap-form";
import { DiscountTabs, DiscountsView } from "./discounts-view";

async function CapData() {
  await requirePagePermission({ catalog: ["read"] });
  const s = await getAppSettings();
  return <DiscountCapForm value={s.maxDiscountPct} />;
}

async function AllDiscounts() {
  await requirePagePermission({ catalog: ["read"] });
  return <DiscountTabs {...await discountsPageData()} />;
}

// Static route shadows the dynamic [resource] route for "discounts".
export default function DiscountsPage() {
  return (
    <DiscountsView
      cap={
        <Suspense fallback={<DiscountCapSkeleton />}>
          <CapData />
        </Suspense>
      }
      all={
        <Suspense fallback={<AllDiscountsSkeleton />}>
          <AllDiscounts />
        </Suspense>
      }
    />
  );
}
