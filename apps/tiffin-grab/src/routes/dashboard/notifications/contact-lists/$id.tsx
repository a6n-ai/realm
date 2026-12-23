import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/contact-lists/[id]/loading";
import { ContactListView } from "@/app/(dashboard)/dashboard/notifications/contact-lists/[id]/contact-list-view";
import { loadContactList } from "../../../../lib/campaigns.fns";

export const Route = createFileRoute("/dashboard/notifications/contact-lists/$id")({
  loader: ({ params }) => loadContactList({ data: params.id }),
  pendingComponent: Loading,
  component: function ContactListPage() {
    const data = Route.useLoaderData();
    return <ContactListView key={data.publicId} {...data} />;
  },
});
