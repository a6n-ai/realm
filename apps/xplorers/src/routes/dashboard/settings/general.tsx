import { createFileRoute } from "@tanstack/react-router";
import { GeneralView } from "@/app/(dashboard)/dashboard/settings/general/general-view";
import { loadSettingsGeneral } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/general")({
  loader: () => loadSettingsGeneral(),
  component: function GeneralSettingsPage() {
    return <GeneralView {...Route.useLoaderData()} />;
  },
});
