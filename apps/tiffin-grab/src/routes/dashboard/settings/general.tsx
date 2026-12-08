import { createFileRoute } from "@tanstack/react-router";
import { SettingsIcon } from "lucide-react";
import { CutoffChangesCard } from "@/app/(dashboard)/dashboard/settings/general/cutoff-changes-card";
import Loading from "@/app/(dashboard)/dashboard/settings/general/loading";
import { SettingsForm } from "@/app/(dashboard)/dashboard/settings/general/settings-form";
import { PageHeader, SectionCard } from "@/components/ds";
import { loadCutoffChanges, loadGeneralSettings } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/general")({
  loader: async () => {
    const [settings, cutoff] = await Promise.all([loadGeneralSettings(), loadCutoffChanges()]);
    return { settings, cutoff };
  },
  pendingComponent: Loading,
  component: function General() {
    const { settings, cutoff } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={SettingsIcon} title="General" />
        <SectionCard title="Time & cutoff" subtitle="App timezone and order cutoff.">
          <SettingsForm {...settings} />
        </SectionCard>
        <CutoffChangesCard {...cutoff} />
      </div>
    );
  },
});
