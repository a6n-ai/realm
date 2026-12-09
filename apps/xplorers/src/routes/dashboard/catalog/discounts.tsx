import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/loading";
import { DiscountsView } from "@/app/(dashboard)/dashboard/catalog/discounts/discounts-view";
import { loadCatalogDiscounts } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/discounts")({
  loader: () => loadCatalogDiscounts(),
  pendingComponent: Loading,
  component: function CatalogDiscountsPage() {
    return <DiscountsView {...Route.useLoaderData()} />;
  },
});
