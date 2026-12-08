import { Suspense } from "react";
import { AlarmClockIcon } from "lucide-react";
import { PageHeader } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { getAppSettings } from "@/lib/settings";
import { cutoffChangesPageData } from "@/lib/settings/cutoff-changes.service";
import { CutoffChangesCard, CutoffChangesSkeleton } from "./cutoff-changes-card";
import { CutoffNow, CutoffNowSkeleton } from "./cutoff-now";

export default async function CutoffSettingsPage() {
  await requirePagePermission({ settings: ["read"] });
  return (
    <div className="grid gap-6">
      <PageHeader icon={AlarmClockIcon} title="Cutoff" />
      <Suspense fallback={<CutoffNowSkeleton />}>
        <NowData />
      </Suspense>
      <Suspense fallback={<CutoffChangesSkeleton />}>
        <ChangesData />
      </Suspense>
    </div>
  );
}

async function NowData() {
  return <CutoffNow hour={(await getAppSettings()).cutoffHour} />;
}

async function ChangesData() {
  return <CutoffChangesCard {...await cutoffChangesPageData()} />;
}
