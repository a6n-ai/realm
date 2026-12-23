import { createFileRoute } from "@tanstack/react-router";
import { CoinsIcon, MailIcon, UserRoundIcon, UsersIcon, ZapIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/customer-groups/(index)/loading";
import { GroupsTable } from "@/app/(dashboard)/dashboard/customer-groups/groups-table";
import { CustomerGroupsChrome } from "@/app/(dashboard)/dashboard/customer-groups/groups-chrome";
import { NewGroupDialog } from "@/app/(dashboard)/dashboard/customer-groups/new-group-dialog";
import { StatCards, type StatCardItem } from "@/components/dashboard/stat-cards";
import { loadCustomerGroups } from "../../../lib/customer-groups.fns";

export const Route = createFileRoute("/dashboard/customer-groups/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => {
    // Opening or closing the new-group dialog is not a change of list.
    const { new: _dialog, ...query } = search;
    return { query };
  },
  loader: ({ deps }) => loadCustomerGroups({ data: deps.query }),
  pendingComponent: Loading,
  component: function CustomerGroups() {
    const { stats, groupsHref, cities, maxRows, ...table } = Route.useLoaderData();
    const cards: StatCardItem[] = [
      { label: "Groups", value: stats.groups.toLocaleString(), icon: UsersIcon, hint: "created in selected range", href: groupsHref },
      {
        label: "Members",
        value: stats.members.toLocaleString(),
        icon: UserRoundIcon,
        hint: stats.groups ? `avg ${Math.round(stats.members / stats.groups)} per group` : "no groups in range",
      },
      ...(stats.wallet
        ? [
            { label: "Actions", value: stats.wallet.actions.toLocaleString(), icon: ZapIcon, hint: "coins, emails and coupons" },
            { label: "Coins via groups", value: stats.wallet.coinsViaGroups.toLocaleString(), icon: CoinsIcon, hint: "awarded to members" },
          ]
        : []),
      { label: "Emails sent", value: stats.emailsSent.toLocaleString(), icon: MailIcon, hint: "campaigns made from groups" },
    ];
    return (
      <CustomerGroupsChrome
        actions={<NewGroupDialog cities={cities} maxRows={maxRows} />}
        stats={<StatCards items={cards} />}
        list={<GroupsTable spec={[{ kind: "search", fields: ["name"] }]} {...table} />}
      />
    );
  },
});
