import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { TeamsSkeleton } from "@foundry/ui/admin/org/skeletons";
import { TeamsScreen } from "@foundry/ui/admin/org/teams";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { errorText } from "../../../../lib/error-copy";
import { addTeamMemberFn, createTeamFn, deleteTeamFn, listTeamsFn, removeTeamMemberFn, renameTeamFn } from "../../../../lib/teams/teams.fns";

export const Route = createFileRoute("/app/staff/organization/teams")({
  loader: () => listTeamsFn(),
  pendingComponent: TeamsSkeleton,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: TeamsPage,
});

function TeamsPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  if (!data) return <DeniedState />;
  return (
    <TeamsScreen
      teams={data.teams}
      people={data.people}
      canCreate={data.canCreate}
      canDelete={data.canDelete}
      actions={{
        create: (name) => createTeamFn({ data: { name } }),
        rename: (id, name) => renameTeamFn({ data: { id, name } }),
        remove: (id) => deleteTeamFn({ data: { id } }),
        addMember: (teamId, userId) => addTeamMemberFn({ data: { teamId, userId } }),
        removeMember: (teamId, userId) => removeTeamMemberFn({ data: { teamId, userId } }),
      }}
      errorText={errorText}
      onChanged={() => router.invalidate()}
    />
  );
}
