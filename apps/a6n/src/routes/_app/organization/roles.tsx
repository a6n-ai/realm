import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { RolesScreen } from "@foundry/console/org/roles";
import { RolesSkeleton } from "@foundry/console/org/skeletons";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PERMISSION_GROUPS } from "../../../lib/auth/permissions";
import { errorText } from "../../../lib/error-copy";
import { createRoleFn, deleteRoleFn, listRolesFn, updateRoleFn } from "../../../lib/roles/roles.fns";

export const Route = createFileRoute("/_app/organization/roles")({
  loader: () => listRolesFn(),
  pendingComponent: RolesSkeleton,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: RolesPage,
});

function RolesPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  if (!data) return <DeniedState />;
  return (
    <RolesScreen
      roles={data.roles}
      groups={PERMISSION_GROUPS}
      mine={data.mine}
      canCreate={data.canCreate}
      canUpdate={data.canUpdate}
      canDelete={data.canDelete}
      permissionCount={(n) => `${n} permissions`}
      actions={{
        create: (input) => createRoleFn({ data: input }),
        update: (input) => updateRoleFn({ data: input }),
        remove: (name) => deleteRoleFn({ data: { name } }),
      }}
      errorText={errorText}
      onChanged={() => router.invalidate()}
    />
  );
}
