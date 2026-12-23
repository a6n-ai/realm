import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(public)/checkout/loading";
import { CheckoutPageView } from "@/components/checkout/checkout-page-view";
import { loadCheckout } from "../../lib/funnel-pages.fns";

export const Route = createFileRoute("/_funnel/checkout")({
  preload: false,
  loader: () => loadCheckout(),
  pendingComponent: Loading,
  component: function CheckoutRoute() {
    return <CheckoutPageView {...Route.useLoaderData()} />;
  },
});
