import { createFileRoute } from "@tanstack/react-router";
import { saveStreamRouting } from "@/app/(dashboard)/dashboard/settings/email-tracking/actions";
import Loading from "@/app/(dashboard)/dashboard/settings/email-tracking/advanced/loading";
import { SesRoutingSection } from "@/app/(dashboard)/dashboard/settings/email-tracking/ses-routing-section";
import { loadEmailRouting } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/email-tracking/advanced")({
  loader: () => loadEmailRouting(),
  pendingComponent: Loading,
  component: function Advanced() {
    return <SesRoutingSection streams={Route.useLoaderData()} onSave={saveStreamRouting} />;
  },
});
