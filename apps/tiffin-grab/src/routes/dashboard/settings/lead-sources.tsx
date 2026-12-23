import { createFileRoute } from "@tanstack/react-router";
import { Webhook } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/settings/lead-sources/loading";
import { LeadSourcesManager } from "@/app/(dashboard)/dashboard/settings/lead-sources/manager";
import { PageHeader } from "@/components/ds";
import { loadLeadSources } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/lead-sources")({
  loader: () => loadLeadSources(),
  pendingComponent: Loading,
  component: function LeadSources() {
    return (
      <div className="grid gap-6">
        <PageHeader icon={Webhook} title="Lead sources" />
        <LeadSourcesManager sources={Route.useLoaderData()} />
      </div>
    );
  },
});
