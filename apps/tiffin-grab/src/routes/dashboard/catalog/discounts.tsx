import { createFileRoute } from "@tanstack/react-router";
import { DiscountCapForm } from "@/app/(dashboard)/dashboard/catalog/discounts/discount-cap-form";
import { DiscountTabs, DiscountsView } from "@/app/(dashboard)/dashboard/catalog/discounts/discounts-view";
import Loading from "@/app/(dashboard)/dashboard/catalog/discounts/loading";
import { loadCatalogDiscounts } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/discounts")({
  loader: () => loadCatalogDiscounts(),
  pendingComponent: Loading,
  component: function CatalogDiscountsPage() {
    const data = Route.useLoaderData();
    return <DiscountsView cap={<DiscountCapForm value={data.maxDiscountPct} />} all={<DiscountTabs {...data} />} />;
  },
});
