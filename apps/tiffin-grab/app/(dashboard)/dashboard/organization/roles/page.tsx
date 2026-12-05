import { Suspense } from "react";
import { SectionCard } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { rolesPageData } from "@/lib/services/organization.page-data";
import { RolesTableSkeleton } from "./roles-table";
import { RolesView } from "./roles-view";

type SearchParams = Promise<{ role?: string }>;

export default function RolesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense
      fallback={
        <SectionCard title="Roles">
          <RolesTableSkeleton />
        </SectionCard>
      }
    >
      <RolesData searchParams={searchParams} />
    </Suspense>
  );
}

// An unreadable list throws to organization/error.tsx, which shows the inline error with Retry.
async function RolesData({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ ac: ["read"] });
  const { role } = await searchParams;
  return <RolesView selected={role} {...await rolesPageData()} />;
}
