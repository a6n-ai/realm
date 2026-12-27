import { createFileRoute } from "@tanstack/react-router";
import { TicketPercentIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { DiscountsView } from "@/app/(dashboard)/dashboard/catalog/discounts/discounts-view";
import { loadCatalogDiscounts } from "../../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/discounts/")({
  loader: () => loadCatalogDiscounts(),
  pendingComponent: () => <LoadingView icon={TicketPercentIcon} title="Discounts" layout="list" stats={4} columns={5} />,
  component: function CatalogDiscountsPage() {
    return <DiscountsView {...Route.useLoaderData()} />;
  },
});
