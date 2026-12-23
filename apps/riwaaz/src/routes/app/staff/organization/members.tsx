import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { MembersScreen, type MemberSearch, STATUS_FACET } from "@foundry/ui/admin/org/members";
import { MembersSkeleton } from "@foundry/ui/admin/org/skeletons";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { errorText } from "../../../../lib/error-copy";
import { changeRoleFn, inviteFn, listTeamFn, removeFn, resendInviteFn } from "../../../../lib/team/team.fns";

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/app/staff/organization/members")({
  validateSearch: (s: Record<string, unknown>): MemberSearch => ({
    q: str(typeof s.q === "number" ? String(s.q) : s.q),
    role: str(s.role)?.slice(0, 64),
    status: STATUS_FACET.options.find((o) => o.value === s.status)?.value,
  }),
  loader: () => listTeamFn(),
  pendingComponent: () => <MembersSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MembersPage,
});

function MembersPage() {
  const team = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const router = useRouter();
  if (!team) return <DeniedState />;
  return (
    <MembersScreen
      members={team.members}
      statuses={team.statuses}
      selfId={shell.user.id}
      roles={team.roles}
      canChangeRoles={team.canChangeRoles}
      canRemove={team.canRemove}
      search={search}
      onSearch={(next) => navigate({ search: next, replace: true })}
      actions={{
        invite: (data) => inviteFn({ data }),
        resend: (id) => resendInviteFn({ data: { id } }),
        remove: (id) => removeFn({ data: { id } }),
        changeRole: (id, role) => changeRoleFn({ data: { id, role } }),
      }}
      errorText={errorText}
      onChanged={() => router.invalidate()}
    />
  );
}
