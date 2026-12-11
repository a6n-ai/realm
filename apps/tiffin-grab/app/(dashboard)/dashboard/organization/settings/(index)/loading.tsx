import { SectionCard } from "@/components/ds";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { ClientsListSkeleton } from "../clients-list";

export default function Loading() {
  return (
    <>
      <StatCardsSkeleton count={3} />
      <SectionCard title="Clients" subtitle="The businesses you run. Open one to edit its details, address and members.">
        <ClientsListSkeleton />
      </SectionCard>
    </>
  );
}
