import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/settings/integrations/(index)/loading";
import { Marketplace } from "@/app/(dashboard)/dashboard/settings/integrations/marketplace";
import { loadMarketplace } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/integrations/")({
  loader: () => loadMarketplace(),
  pendingComponent: Loading,
  component: function Integrations() {
    return <Marketplace statuses={Route.useLoaderData()} />;
  },
});
