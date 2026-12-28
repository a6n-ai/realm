import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/contact-lists/(index)/loading";
import { ContactListsTable } from "@/app/(dashboard)/dashboard/notifications/contact-lists/contact-lists-table";
import { ContactListActions, ContactListStats } from "@/app/(dashboard)/dashboard/notifications/contact-lists/contact-lists-top";
import { ListsUnavailable } from "@/components/campaigns/lists-unavailable";
import { SectionCard } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";
import { CONTACT_LISTS_SPEC } from "@/lib/notifications/list-specs";
import { loadContactLists } from "../../../../lib/campaigns.fns";

export const Route = createFileRoute("/dashboard/notifications/contact-lists/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadContactLists({ data: deps.query }),
  pendingComponent: Loading,
  component: function ContactListsPage() {
    const lists = Route.useLoaderData();
    if (!lists.ok) return <ListsUnavailable />;
    const { stats, table } = lists.data;
    return (
      <div className="space-y-6">
        <SectionDateRange />
        <ContactListStats {...stats} />
        <SectionCard title="Contact lists" subtitle="Uploaded audiences, with how consent was obtained." action={<ContactListActions />}>
          <ContactListsTable spec={CONTACT_LISTS_SPEC} {...table} />
        </SectionCard>
      </div>
    );
  },
});
