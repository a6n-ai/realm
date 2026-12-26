import { createFileRoute } from "@tanstack/react-router";
import { DeliveriesPageView } from "@/components/customer/deliveries/deliveries-page-view";
import { PageLoading } from "@/components/customer/page-loading";
import { loadDeliveries } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => search,
  preload: false,
  loader: ({ deps }) => loadDeliveries({ data: deps }),
  pendingComponent: PageLoading,
  component: function Deliveries() {
    return <DeliveriesPageView data={Route.useLoaderData()} />;
  },
});
