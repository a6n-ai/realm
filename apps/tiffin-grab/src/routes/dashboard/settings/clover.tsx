import { createFileRoute } from "@tanstack/react-router";
import { CreditCardIcon } from "lucide-react";
import { CloverPanel } from "@/app/(dashboard)/dashboard/settings/clover/clover-panel";
import Loading from "@/app/(dashboard)/dashboard/settings/clover/loading";
import { PageHeader } from "@/components/ds";
import { loadClover } from "../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/clover")({
  preload: false,
  loader: () => loadClover(),
  pendingComponent: Loading,
  component: function Clover() {
    return (
      <div className="grid gap-6">
        <PageHeader icon={CreditCardIcon} title="Clover" subtitle="Settings for the Clover plugin installed under Integrations." />
        <CloverPanel {...Route.useLoaderData()} integrationsHref="/dashboard/settings/integrations" />
      </div>
    );
  },
});
