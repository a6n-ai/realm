import { SectionCard } from "@/components/ds";
import type { rolesPageData } from "@/lib/services/organization.page-data";
import { RoleEditor } from "./role-editor";
import { RolesTable } from "./roles-table";

export function RolesView({ selected, roles, resources, grantable, canCreate, canUpdate, canDelete, members }: Awaited<ReturnType<typeof rolesPageData>> & { selected?: string }) {
  const current = roles.find((r) => r.name === selected);

  if (current) {
    return (
      <RoleEditor
        // Re-seeds the draft when the server set changes (save, refresh).
        key={`${current.name}:${JSON.stringify(current.permission)}`}
        role={current}
        resources={resources}
        grantable={grantable}
        canUpdate={canUpdate}
        canDelete={canDelete}
        members={members}
      />
    );
  }

  return (
    <SectionCard
      title="Roles"
      subtitle="What each role can do in this organization. Built-in roles are fixed; create your own for everything in between."
    >
      <RolesTable roles={roles} resources={resources} grantable={grantable} canCreate={canCreate} />
    </SectionCard>
  );
}
