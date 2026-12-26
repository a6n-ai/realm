import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { MembersScreen, type MemberSearch, STATUS_FACET } from "@foundry/ui/admin/org/members";
import { MembersSkeleton } from "@foundry/ui/admin/org/skeletons";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { ReportsToDialog } from "../../../components/team/reports-to-dialog";
import { errorText } from "../../../lib/error-copy";
import { changeRoleFn, inviteFn, listTeamFn, removeFn, resendInviteFn } from "../../../lib/team/team.fns";

const OPEN_INQUIRIES = { header: "Open inquiries", numeric: true, secondary: true };

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/_app/organization/members")({
  validateSearch: (s: Record<string, unknown>): MemberSearch => ({
    q: str(typeof s.q === "number" ? String(s.q) : s.q),
    role: str(s.role)?.slice(0, 64),
    status: STATUS_FACET.options.find((o) => o.value === s.status)?.value,
  }),
  preload: false, // the loader asks Relay about every open invite
  loader: () => listTeamFn(),
  pendingComponent: () => <MembersSkeleton extraColumns={[{ ...OPEN_INQUIRIES, w: "w-6" }]} />,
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
  const [reporting, setReporting] = useState<{ id: string; name: string; managerId: string | null } | null>(null);
  if (!team) return <DeniedState />;
  return (
    <>
      <MembersScreen
        members={team.members}
        statuses={team.statuses}
        selfId={shell.user.id}
        roles={team.roles}
        canChangeRoles={team.canChangeRoles}
        canRemove={team.canRemove}
        extraColumns={[{ ...OPEN_INQUIRIES, cell: (m) => m.openInquiries }]}
        rowActions={(m) => [{ label: "Reports to", onSelect: () => setReporting(m), hidden: !team.canSetManager || m.status !== "active" }]}
        emptyDescription="Invite someone above to start sharing inquiries."
        removeDescription={(m) => `${m.email} loses access now. Their open inquiries become unassigned.`}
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
      {reporting ? <ReportsToDialog member={reporting} people={team.members.filter((p) => p.status === "active")} onClose={() => setReporting(null)} /> : null}
    </>
  );
}
