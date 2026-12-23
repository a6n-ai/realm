import { PlusIcon, RepeatIcon, ShoppingBagIcon, UserPlusIcon, UsersIcon, UserXIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { StatCards } from "@/components/dashboard/stat-cards";
import { CUSTOMER_SPEC } from "@/lib/customers/customer-facets";
import type { customerListDataD1 as customerListData, customerStatsD1 as customerStats, newCustomerDataD1 as newCustomerData } from "@/lib/customers/customers-list.page-data.d1";
import { CustomerPaymentsList } from "./customer-payments-list";
import { CustomersList } from "./customers-list";
import { InvitePendingButton } from "./invite-pending-button";
import { NewCustomerSheet } from "./new-customer-sheet";

const ICONS = { total: UsersIcon, ordered: ShoppingBagIcon, none: UserXIcon, repeat: RepeatIcon, week: UserPlusIcon };

export function CustomerStatCards({ stats }: { stats: Awaited<ReturnType<typeof customerStats>> }) {
  return <StatCards items={stats.map(({ key, ...item }) => ({ ...item, icon: ICONS[key] }))} />;
}

export function CustomersTable({ tab, canFinance, list }: { tab: "all" | "payments"; canFinance: boolean; list: Awaited<ReturnType<typeof customerListData>> }) {
  const props = { ...list, spec: CUSTOMER_SPEC };
  return tab === "payments" ? <CustomerPaymentsList {...props} /> : <CustomersList {...props} canFinance={canFinance} />;
}

export function NewCustomerButton({ data }: { data: Awaited<ReturnType<typeof newCustomerData>> }) {
  if (!data) return null;
  return (
    <NewCustomerSheet
      {...data}
      trigger={
        <Button>
          <PlusIcon className="size-4" />
          New customer
        </Button>
      }
    />
  );
}

export function InvitePending({ count }: { count: number | null }) {
  return count == null ? null : <InvitePendingButton count={count} />;
}
