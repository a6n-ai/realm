import { createFileRoute } from "@tanstack/react-router";
import { SettingsIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/settings/general/loading";
import { SettingsForm } from "@/app/(dashboard)/dashboard/settings/general/settings-form";
import { PageHeader, SectionCard } from "@/components/ds";
import { loadGeneralSettings } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/general")({
  loader: () => loadGeneralSettings(),
  pendingComponent: Loading,
  component: function General() {
    const settings = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={SettingsIcon} title="General" />
        <SectionCard title="Time & region" subtitle="App timezone, currency, phone country and pause limits.">
          <SettingsForm {...settings} />
        </SectionCard>
      </div>
    );
  },
});
