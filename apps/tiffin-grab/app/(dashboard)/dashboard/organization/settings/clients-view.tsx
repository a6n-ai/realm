import { SectionCard } from "@/components/ds";
import { StatCards, StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import type { clientsPageData } from "@/lib/services/organization.page-data";
import { clientStats } from "../org-stats";
import { ClientsList, ClientsListSkeleton } from "./clients-list";

function ClientsCard({ children }: { children: React.ReactNode }) {
  return (
    <SectionCard title="Clients" subtitle="Your brand and its franchises. Open one to edit its details, address and members.">
      {children}
    </SectionCard>
  );
}

export function ClientsSkeleton() {
  return (
    <>
      <StatCardsSkeleton count={5} />
      <ClientsCard>
        <ClientsListSkeleton />
      </ClientsCard>
    </>
  );
}

export function ClientsView({ rows, sort }: Awaited<ReturnType<typeof clientsPageData>>) {
  return (
    <>
      <StatCards items={clientStats(rows)} />
      <ClientsCard>
        <ClientsList rows={rows} sort={sort} />
      </ClientsCard>
    </>
  );
}
