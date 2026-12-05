import { Suspense } from "react";
import { requirePagePermission } from "@/lib/auth/guards";
import { organizationOverviewData } from "@/lib/services/organization.page-data";
import { OverviewSkeleton, OverviewView } from "./overview-view";

export default function OrganizationOverviewPage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <OverviewData />
    </Suspense>
  );
}

async function OverviewData() {
  await requirePagePermission({ member: ["update"] });
  return <OverviewView {...await organizationOverviewData()} />;
}
