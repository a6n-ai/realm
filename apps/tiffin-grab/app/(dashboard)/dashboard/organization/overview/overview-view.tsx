import type { Bound } from "@/lib/runtime/bound";
import Link from "@/lib/web/link";
import { SectionCard } from "@/components/ds";
import { StatCards, StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import type { Attention } from "@/lib/services/org-health";
import type { organizationOverviewData } from "@/lib/services/organization.page-data.d1";
import { overviewStats } from "../org-stats";
import { RecentActivity, RecentActivitySkeleton } from "./recent-activity";

const ACTIVITY_TITLE = "Recent activity";
const ACTIVITY_SUBTITLE = "Invites sent and staff who joined, newest first.";
const ATTENTION_TITLE = "Needs attention";
const ATTENTION_SUBTITLE = "Things to fix before they block someone.";
const INVITES = "/dashboard/organization/people";
const MEMBERS = "/dashboard/organization/people";
const CLIENTS = "/dashboard/organization/settings";

export function OverviewSkeleton() {
  return (
    <>
      <StatCardsSkeleton count={4} />
      <SectionCard title={ACTIVITY_TITLE} subtitle={ACTIVITY_SUBTITLE}>
        <RecentActivitySkeleton />
      </SectionCard>
    </>
  );
}

export function OverviewView({ clients, staff, pendingInvites, attention, activity }: Awaited<ReturnType<Bound<typeof organizationOverviewData>>>) {
  return (
    <>
      <StatCards items={overviewStats(clients, staff, pendingInvites)} />
      <SectionCard title={ATTENTION_TITLE} subtitle={ATTENTION_SUBTITLE}>
        <NeedsAttention attention={attention} />
      </SectionCard>
      <SectionCard title={ACTIVITY_TITLE} subtitle={ACTIVITY_SUBTITLE}>
        <RecentActivity items={activity} />
      </SectionCard>
    </>
  );
}

function NeedsAttention({ attention }: { attention: Attention }) {
  const items: { href: string; text: string }[] = [];
  if (attention.expiringInvites > 0) {
    items.push({ href: `${INVITES}?invite=pending`, text: `${countText(attention.expiringInvites, "invite")} expire within 48 hours` });
  }
  if (attention.expiredInvites > 0) {
    items.push({ href: `${INVITES}?invite=expired`, text: `${countText(attention.expiredInvites, "invite")} expired` });
  }
  if (attention.noRoleMemberships > 0) {
    items.push({ href: MEMBERS, text: `${countText(attention.noRoleMemberships, "person", "people")} with no role, so no access` });
  }
  for (const f of attention.ownerlessClients) {
    items.push({ href: `${CLIENTS}/${f.id}`, text: `${f.name} has no owner` });
  }
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Nothing needs attention.</p>;
  return (
    <ul className="grid gap-2">
      {items.map((item) => (
        <li key={item.text}>
          <Link href={item.href} className="text-sm underline-offset-4 hover:underline">
            {item.text}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function countText(n: number, singular: string, plural = `${singular}s`) {
  return `${n} ${n === 1 ? singular : plural}`;
}
