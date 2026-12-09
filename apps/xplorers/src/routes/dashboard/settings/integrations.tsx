import { createFileRoute } from "@tanstack/react-router";
import { PuzzleIcon } from "lucide-react";
import { PageHeader } from "@foundry/design-system";
import { IntegrationsView } from "@/app/(dashboard)/dashboard/settings/integrations/integrations-view";
import { PluginsCatalogSkeleton } from "@/app/(dashboard)/dashboard/settings/integrations/plugins-catalog";
import { loadSettingsIntegrations } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/integrations")({
  loader: () => loadSettingsIntegrations(),
  pendingComponent: () => (
    <div className="grid gap-6">
      <PageHeader icon={PuzzleIcon} title="Integrations" subtitle="Activate Payments to collect booking fees." />
      <PluginsCatalogSkeleton />
    </div>
  ),
  component: function IntegrationsSettingsPage() {
    return <IntegrationsView {...Route.useLoaderData()} />;
  },
});
