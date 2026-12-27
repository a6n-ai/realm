import { DeniedState } from "@foundry/ui/admin/error-state";
import { PluginMarketplace, PluginMarketplaceSkeleton } from "@foundry/ui/plugin-marketplace";
import { createFileRoute } from "@tanstack/react-router";
import { IntegrationError } from "../../../../../components/payments/integration-error";
import { caravanSettingsFn } from "../../../../../lib/caravan/caravan.fns";
import { stripeSettingsFn } from "../../../../../lib/payments/payments.fns";
import { PLUGINS } from "../../../../../lib/plugins";

export const Route = createFileRoute("/app/staff/settings/integrations/")({
  loader: async () => {
    const [payments, caravan] = await Promise.all([stripeSettingsFn(), caravanSettingsFn()]);
    return { payments, caravan };
  },
  pendingComponent: () => <PluginMarketplaceSkeleton cards={PLUGINS.length} />,
  errorComponent: IntegrationError,
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const { payments: s, caravan } = Route.useLoaderData();
  if (!s) return <DeniedState />;
  return (
    <PluginMarketplace
      // A role without the delivery settings cannot set Caravan up, so it is not offered.
      plugins={PLUGINS.filter((p) => p.id !== "caravan" || caravan)}
      statuses={{
        cash: { installed: s.cod, statusLabel: "On" },
        stripe: { installed: s.connected, statusLabel: s.livemode ? "Connected · Live" : "Connected · Test" },
        caravan: { installed: Boolean(caravan?.connected), statusLabel: "Connected" },
      }}
    />
  );
}
