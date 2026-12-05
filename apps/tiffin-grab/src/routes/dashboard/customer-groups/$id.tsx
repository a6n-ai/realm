import { createFileRoute } from "@tanstack/react-router";
import { CoinsIcon, HistoryIcon, MailIcon, PlayIcon, UsersIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/customer-groups/[id]/loading";
import { GroupView } from "@/app/(dashboard)/dashboard/customer-groups/[id]/group-view";
import { StatCards, type StatCardItem } from "@/components/dashboard/stat-cards";
import { ACTION_LABEL } from "@/lib/customer-groups/action-labels";
import { formatEpoch } from "@/lib/format/datetime";
import { loadCustomerGroup } from "../../../lib/customer-groups.fns";

export const Route = createFileRoute("/dashboard/customer-groups/$id")({
  loader: ({ params }) => loadCustomerGroup({ data: params.id }),
  pendingComponent: Loading,
  component: function CustomerGroup() {
    const { group, members, actions, stats: s, timezone, canWallet, canFinance } = Route.useLoaderData();
    const base = `/dashboard/customer-groups/${group.publicId}`;
    const cards: StatCardItem[] = [
      { label: "Members", value: s.members.toLocaleString(), icon: UsersIcon, hint: "customers in this group", href: base },
      { label: "Email on", value: s.emailOn.toLocaleString(), icon: MailIcon, hint: "can be emailed", href: `${base}?m_email=on` },
      ...(s.coinsGiven != null ? [{ label: "Coins given", value: s.coinsGiven.toLocaleString(), icon: CoinsIcon, hint: "through this group" }] : []),
      { label: "Actions run", value: s.actionsRun.toLocaleString(), icon: PlayIcon, hint: "incl. campaigns", href: `${base}?tab=activity` },
      {
        label: "Last action",
        value: s.lastAction ? (ACTION_LABEL[s.lastAction.kind] ?? s.lastAction.kind) : "None yet",
        icon: HistoryIcon,
        hint: s.lastAction ? formatEpoch(s.lastAction.createdAt, { mode: "date", timeZone: timezone }) : "nothing done yet",
      },
    ];
    return <GroupView group={group} members={members} actions={actions} stats={<StatCards items={cards} />} canWallet={canWallet} canFinance={canFinance} />;
  },
});
