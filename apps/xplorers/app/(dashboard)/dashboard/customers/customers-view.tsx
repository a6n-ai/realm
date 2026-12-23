import { CalendarCheckIcon, UserCheckIcon, UserPlusIcon, UsersIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard, StatGrid } from "@foundry/design-system";
import type { customersPageData } from "@/lib/customers/customers.page-data";
import { CustomersList } from "./customers-list";

export function CustomersView({ stats, ...list }: Awaited<ReturnType<typeof customersPageData>>) {
  return (
    <PageShell>
      <PageHeader icon={UsersIcon} title="Customers" subtitle="People who book classes and sign in at /me." />
      <StatGrid
        cols={4}
        items={[
          { label: "Total customers", value: String(stats.total), icon: UsersIcon },
          { label: "Active", value: String(stats.active), icon: UserCheckIcon },
          { label: "With bookings", value: String(stats.withBookings), icon: CalendarCheckIcon },
          { label: "New this week", value: String(stats.newThisWeek), icon: UserPlusIcon },
        ]}
      />
      <SectionCard title="All customers">
        <CustomersList {...list} />
      </SectionCard>
    </PageShell>
  );
}
