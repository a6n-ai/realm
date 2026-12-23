import { createFileRoute } from "@tanstack/react-router";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { DiscountsView } from "@/app/(dashboard)/dashboard/catalog/discounts/discounts-view";
import { loadCatalogDiscounts } from "../../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/discounts/")({
  loader: () => loadCatalogDiscounts(),
  pendingComponent: LoadingView,
  component: function CatalogDiscountsPage() {
    return <DiscountsView {...Route.useLoaderData()} />;
  },
});
