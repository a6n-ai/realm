import { createFileRoute } from "@tanstack/react-router";
import { SparklesIcon } from "lucide-react";
import { PageHeader } from "@foundry/design-system";
import { PageLoading } from "@foundry/navigation/page-loading";
import { PersonalizationView } from "@/app/(dashboard)/dashboard/settings/personalization/personalization-view";
import { loadSettingsPersonalization } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/personalization")({
  loader: () => loadSettingsPersonalization(),
  pendingComponent: () => <PageLoading header={<PageHeader icon={SparklesIcon} title="Personalization" subtitle="Build the questions new families answer after signup — one question per screen." />} layout="form" />,
  component: function PersonalizationSettingsPage() {
    return <PersonalizationView {...Route.useLoaderData()} />;
  },
});
