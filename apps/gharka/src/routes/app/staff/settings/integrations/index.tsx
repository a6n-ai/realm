import { DeniedState } from "@foundry/ui/admin/error-state";
import { PluginMarketplace, PluginMarketplaceSkeleton } from "@foundry/ui/plugin-marketplace";
import { createFileRoute } from "@tanstack/react-router";
import { IntegrationError } from "../../../../../components/payments/integration-error";
import { stripeSettingsFn } from "../../../../../lib/payments/payments.fns";
import { PLUGINS } from "../../../../../lib/plugins";

export const Route = createFileRoute("/app/staff/settings/integrations/")({
  loader: () => stripeSettingsFn(),
  pendingComponent: () => <PluginMarketplaceSkeleton cards={PLUGINS.length} />,
  errorComponent: IntegrationError,
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const s = Route.useLoaderData();
  if (!s) return <DeniedState />;
  return (
    <PluginMarketplace
      plugins={PLUGINS}
      statuses={{
        cash: { installed: s.cod, statusLabel: "On" },
        stripe: { installed: s.connected, statusLabel: s.livemode ? "Connected · Live" : "Connected · Test" },
      }}
    />
  );
}
