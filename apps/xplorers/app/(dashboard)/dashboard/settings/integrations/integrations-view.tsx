import { PuzzleIcon } from "lucide-react";
import { type PluginCatalogStatus } from "@foundry/crm";
import { PageHeader } from "@foundry/design-system";
import { PluginsCatalog } from "./plugins-catalog";

export function IntegrationsView({ statuses }: { statuses: Record<string, PluginCatalogStatus> }) {
  return (
    <div className="grid gap-6">
      <PageHeader icon={PuzzleIcon} title="Integrations" subtitle="Activate Payments to collect booking fees." />
      <PluginsCatalog statuses={statuses} />
    </div>
  );
}
