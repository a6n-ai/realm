import { Suspense } from "react";
import { AlarmClockIcon } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { getAppSettings } from "@/lib/settings";
import { cutoffChangesPageData } from "@/lib/settings/cutoff-changes.service";
import { CutoffChangesCard, CutoffChangesSkeleton } from "./cutoff-changes-card";
import { CutoffHourForm, CutoffHourSkeleton } from "./cutoff-hour-form";

export default async function CutoffSettingsPage() {
  await requirePagePermission({ settings: ["read"] });
  return (
    <div className="grid gap-6">
      <PageHeader icon={AlarmClockIcon} title="Cutoff" />
      <SectionCard title="Cutoff hour" subtitle="When the next day's orders lock.">
        <Suspense fallback={<CutoffHourSkeleton />}>
          <HourData />
        </Suspense>
      </SectionCard>
      <Suspense fallback={<CutoffChangesSkeleton />}>
        <ChangesData />
      </Suspense>
    </div>
  );
}

async function HourData() {
  return <CutoffHourForm cutoffHour={(await getAppSettings()).baseCutoffHour} />;
}

async function ChangesData() {
  return <CutoffChangesCard {...await cutoffChangesPageData()} />;
}
