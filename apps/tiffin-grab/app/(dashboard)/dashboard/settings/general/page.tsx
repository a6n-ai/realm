import { requirePagePermission } from "@/lib/auth/guards";
import { Suspense } from "react";
import { SettingsIcon } from "lucide-react";
import { getAppSettings, getDefaultCountrySetting, getPauseDefaultsSetting } from "@/lib/settings";
import { PageHeader, SectionCard } from "@/components/ds";
import { cutoffChangesPageData } from "@/lib/settings/cutoff-changes.service";
import { CutoffChangesCard, CutoffChangesSkeleton } from "./cutoff-changes-card";
import { SettingsForm, SettingsFormSkeleton } from "./settings-form";

export default async function GeneralSettingsPage() {
  await requirePagePermission({ settings: ["read"] });
  return (
    <div className="grid gap-6">
      <PageHeader icon={SettingsIcon} title="General" />
      <SectionCard title="Time & cutoff" subtitle="App timezone and order cutoff.">
        <Suspense fallback={<SettingsFormSkeleton />}>
          <SettingsData />
        </Suspense>
      </SectionCard>
      <Suspense fallback={<CutoffChangesSkeleton />}>
        <CutoffData />
      </Suspense>
    </div>
  );
}

async function CutoffData() {
  return <CutoffChangesCard {...await cutoffChangesPageData()} />;
}

async function SettingsData() {
  const [settings, rawCountry, pauseDefaults] = await Promise.all([
    getAppSettings(),
    getDefaultCountrySetting(),
    getPauseDefaultsSetting(),
  ]);
  return (
    <SettingsForm
      timezone={settings.timezone}
      cutoffHour={settings.baseCutoffHour}
      currency={settings.currency}
      defaultCountry={rawCountry}
      autoCountry={settings.defaultCountry}
      {...pauseDefaults}
    />
  );
}
