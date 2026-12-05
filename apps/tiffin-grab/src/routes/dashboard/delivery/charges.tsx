import { createFileRoute } from "@tanstack/react-router";
import { DeliveryChargesChrome } from "@/app/(dashboard)/dashboard/delivery/charges/delivery-charges-chrome";
import { DeliveryChargesBoundary } from "@/app/(dashboard)/dashboard/delivery/charges/delivery-clients";
import Loading from "@/app/(dashboard)/dashboard/delivery/charges/loading";
import { loadDeliveryCharges } from "../../../lib/delivery.fns";

export const Route = createFileRoute("/dashboard/delivery/charges")({
  loader: () => loadDeliveryCharges(),
  pendingComponent: Loading,
  component: function DeliveryCharges() {
    const { baseCharge, deliveryStrategies, strategyGroups } = Route.useLoaderData();
    return (
      <DeliveryChargesChrome>
        <DeliveryChargesBoundary initialBaseCharge={baseCharge} initialDeliveryStrategies={deliveryStrategies} initialStrategyGroups={strategyGroups} />
      </DeliveryChargesChrome>
    );
  },
});
