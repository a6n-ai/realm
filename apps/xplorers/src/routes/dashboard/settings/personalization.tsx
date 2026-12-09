import { createFileRoute } from "@tanstack/react-router";
import { PersonalizationView } from "@/app/(dashboard)/dashboard/settings/personalization/personalization-view";
import { loadSettingsPersonalization } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/personalization")({
  loader: () => loadSettingsPersonalization(),
  component: function PersonalizationSettingsPage() {
    return <PersonalizationView {...Route.useLoaderData()} />;
  },
});
