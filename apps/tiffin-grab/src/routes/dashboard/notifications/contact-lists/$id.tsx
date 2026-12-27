import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/contact-lists/[id]/loading";
import { ContactListView } from "@/app/(dashboard)/dashboard/notifications/contact-lists/[id]/contact-list-view";
import { ListsUnavailable } from "@/components/campaigns/lists-unavailable";
import { loadContactList } from "../../../../lib/campaigns.fns";

export const Route = createFileRoute("/dashboard/notifications/contact-lists/$id")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search: { q, after } }) => ({ q, after }),
  loader: ({ params, deps }) => loadContactList({ data: { id: params.id, ...deps } }),
  pendingComponent: Loading,
  component: function ContactListPage() {
    const list = Route.useLoaderData();
    if (!list.ok) return <ListsUnavailable />;
    return <ContactListView key={list.data.publicId} {...list.data} />;
  },
});
