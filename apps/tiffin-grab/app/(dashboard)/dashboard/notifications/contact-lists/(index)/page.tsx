import { Suspense } from "react";
import { SectionCard } from "@foundry/design-system";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { requirePagePermission } from "@/lib/auth/guards.d1";
import { withDefaultMonth } from "@/lib/wire/list-dates.d1";
import { contactListsPageData } from "@/lib/wire/notification-pages.d1";
import { CONTACT_LISTS_SPEC } from "@/lib/notifications/list-specs";
import { contactListStats } from "@/lib/wire/notification-pages.d1";
import type { ContactListSortColumn } from "@/lib/notifications/lists.d1";
import { ContactListsTable, ContactListsTableSkeleton } from "../contact-lists-table";
import { ContactListActions, ContactListStats } from "../contact-lists-top";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function ContactListsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ notification: ["read"] });
  return (
    <div className="space-y-6">
      <SectionDateRange />
      <Suspense fallback={<StatsSkeleton />}>
        <StatsData searchParams={searchParams} />
      </Suspense>

      <SectionCard
        title="Contact lists"
        subtitle="Uploaded audiences, with how consent was obtained."
        action={<ContactListActions />}
      >
        <Suspense fallback={<ContactListsTableSkeleton />}>
          <ContactListsData searchParams={searchParams} />
        </Suspense>
      </SectionCard>
    </div>
  );
}

async function StatsData({ searchParams }: { searchParams: SearchParams }) {
  return <ContactListStats {...await contactListStats(await withDefaultMonth(await searchParams))} />;
}

function StatsSkeleton() {
  return <ContactListStats lists={0} contacts={0} />;
}

async function ContactListsData({ searchParams }: { searchParams: SearchParams }) {
  return <ContactListsTable spec={CONTACT_LISTS_SPEC} {...await contactListsPageData(await searchParams)} />;
}

export type { ContactListSortColumn };
