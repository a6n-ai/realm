import { createFileRoute } from "@tanstack/react-router";
import { TruckIcon } from "lucide-react";
import { CaravanForm } from "@/app/(dashboard)/dashboard/settings/caravan/caravan-form";
import Loading from "@/app/(dashboard)/dashboard/settings/caravan/loading";
import { PageHeader, SectionCard } from "@/components/ds";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { loadCaravanSettings } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/caravan")({
  loader: () => loadCaravanSettings(),
  pendingComponent: Loading,
  component: Caravan,
});

function Caravan() {
  const status = Route.useLoaderData();
  return (
    <div className="grid gap-6">
      <PageHeader icon={TruckIcon} title="Caravan" subtitle="Route planning and drivers for each day's deliveries." />
      {!status.installed ? (
        <Alert variant="warning">
          <AlertDescription>Caravan is not installed, so nothing is sent to it. Install it from Settings → Integrations.</AlertDescription>
        </Alert>
      ) : null}
      <SectionCard title="Connection">
        <CaravanForm status={status} />
      </SectionCard>
    </div>
  );
}
