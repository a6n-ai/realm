import { createFileRoute } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { PageHeader, SectionCard } from "@foundry/design-system";
import { UsersTableSkeleton } from "@/app/(dashboard)/dashboard/settings/users/users-table";
import { UsersView } from "@/app/(dashboard)/dashboard/settings/users/users-view";
import { listSearch } from "@/lib/list-search";
import { loadSettingsUsers } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/users")({
  validateSearch: listSearch("role"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadSettingsUsers({ data: deps }),
  pendingComponent: () => (
    <>
      <PageHeader
        icon={UsersIcon}
        title="Users"
        subtitle="Staff accounts. Customers sign in at /me and stay off this list unless you search for the user role."
      />
      <SectionCard title="All accounts">
        <UsersTableSkeleton />
      </SectionCard>
    </>
  ),
  component: function UsersSettingsPage() {
    return <UsersView {...Route.useLoaderData()} />;
  },
});
