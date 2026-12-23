import type { Bound } from "@/lib/runtime/bound";
import { SectionCard } from "@/components/ds";
import { StatCards, StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import type { clientsPageData } from "@/lib/services/organization.page-data.d1";
import { clientStats } from "../org-stats";
import { ClientsList, ClientsListSkeleton } from "./clients-list";

function ClientsCard({ children }: { children: React.ReactNode }) {
  return (
    <SectionCard title="Clients" subtitle="The businesses you run. Open one to edit its details, address and members.">
      {children}
    </SectionCard>
  );
}

export function ClientsSkeleton() {
  return (
    <>
      <StatCardsSkeleton count={3} />
      <ClientsCard>
        <ClientsListSkeleton />
      </ClientsCard>
    </>
  );
}

export function ClientsView({ rows, sort }: Awaited<ReturnType<Bound<typeof clientsPageData>>>) {
  return (
    <>
      <StatCards items={clientStats(rows)} />
      <ClientsCard>
        <ClientsList rows={rows} sort={sort} />
      </ClientsCard>
    </>
  );
}
