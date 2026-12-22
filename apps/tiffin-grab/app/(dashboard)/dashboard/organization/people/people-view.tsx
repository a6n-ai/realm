import type { Bound } from "@/lib/runtime/bound";
import { SectionCard } from "@/components/ds";
import { StatCards, StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import type { peoplePageData } from "@/lib/services/organization.page-data.d1";
import { InvitesList, InvitesListSkeleton } from "../invites/invites-list";
import { InviteUserButton } from "../members/invite-user-button";
import { buildPeopleSpec } from "../members/people-spec";
import { UsersList, UsersListSkeleton } from "../members/users-list";
import { WhoCanFilter } from "../members/who-can-filter";
import { memberStats } from "../org-stats";

export function PeopleSkeleton() {
  return (
    <>
      <StatCardsSkeleton count={5} />
      <SectionCard title="People">
        <UsersListSkeleton />
      </SectionCard>
      <SectionCard title="Invitations">
        <InvitesListSkeleton />
      </SectionCard>
    </>
  );
}

export function PeopleView({ figures, canInvite, platformAdmins, noRoleCount, who, hits, names, resources, list, invites }: Awaited<ReturnType<Bound<typeof peoplePageData>>>) {
  const { options } = list.roleCtx;
  return (
    <>
      <StatCards items={memberStats(figures.staff, figures.access, (r) => figures.builtIns.includes(r))} />
      <SectionCard
        title="People"
        subtitle="Everyone with console access to this organization. Open a person to change their details."
        action={canInvite ? <InviteUserButton roles={options.filter((r) => !r.locked)} /> : undefined}
      >
        <div className="grid gap-4">
          {platformAdmins.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Platform admins with access to every organization:{" "}
              {platformAdmins.join(", ")}
            </p>
          )}
          {noRoleCount > 0 && (
            <p className="text-sm text-muted-foreground">
              {noRoleCount} {noRoleCount === 1 ? "person has" : "people have"} no role, so no access.
            </p>
          )}
          <WhoCanFilter value={who} results={hits} names={names} />
          <UsersList spec={buildPeopleSpec(options, resources)} {...list} />
        </div>
      </SectionCard>
      <SectionCard
        title="Invitations"
        subtitle="Staff invited by email. Expired invites can be resent; pending ones canceled."
      >
        <InvitesList param="invite" {...invites} />
      </SectionCard>
    </>
  );
}
