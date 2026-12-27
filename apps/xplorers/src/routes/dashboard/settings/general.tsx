import { createFileRoute } from "@tanstack/react-router";
import { SettingsIcon } from "lucide-react";
import { PageHeader } from "@foundry/design-system";
import { PageLoading } from "@foundry/navigation/page-loading";
import { GeneralView } from "@/app/(dashboard)/dashboard/settings/general/general-view";
import { loadSettingsGeneral } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/general")({
  loader: () => loadSettingsGeneral(),
  pendingComponent: () => <PageLoading header={<PageHeader icon={SettingsIcon} title="General" subtitle="Timezone and currency for the whole studio." />} layout="form" />,
  component: function GeneralSettingsPage() {
    return <GeneralView {...Route.useLoaderData()} />;
  },
});
