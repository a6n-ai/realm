import { createFileRoute } from "@tanstack/react-router";
import { SettingsIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/settings/(index)/loading";
import { SettingsDirectory } from "@/app/(dashboard)/dashboard/settings/settings-directory";
import { PageHeader } from "@/components/ds";
import { loadSettingsDirectory } from "../../../lib/settings-misc.fns";

export const Route = createFileRoute("/dashboard/settings/")({
  loader: () => loadSettingsDirectory(),
  pendingComponent: Loading,
  component: function Settings() {
    return (
      <>
        <PageHeader icon={SettingsIcon} title="Settings" subtitle="Configure how the platform runs." />
        <SettingsDirectory installedPluginIds={Route.useLoaderData()} />
      </>
    );
  },
});
