import { UsersIcon } from "lucide-react";
import { PageHeader, SectionCard } from "@foundry/design-system";
import { InviteUserButton } from "./invite-user-button";
import { UsersTable } from "./users-table";

export function UsersView({ inviteRoles, ...table }: { inviteRoles: { value: string; label: string }[] } & Parameters<typeof UsersTable>[0]) {
  return (
    <>
      <PageHeader
        icon={UsersIcon}
        title="Users"
        subtitle="Staff accounts. Customers sign in at /me and stay off this list unless you search for the user role."
        actions={inviteRoles.length ? <InviteUserButton roles={inviteRoles} /> : undefined}
      />
      <SectionCard title="All accounts">
        <UsersTable {...table} />
      </SectionCard>
    </>
  );
}
