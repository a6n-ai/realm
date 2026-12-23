import type { ReactNode } from "react";
import Link from "@/lib/web/link";
import { BanknoteIcon, CalendarClockIcon, CircleAlertIcon, CoinsIcon, CreditCardIcon, DownloadIcon, GiftIcon, TrendingDownIcon, TrendingUpIcon, TruckIcon, Undo2Icon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import { StatCards } from "@/components/dashboard/stat-cards";
import { EmptyState, SectionCard, type FacetDef } from "@/components/ds";
import { Badge } from "@/components/reui/badge";
import type { customerActivityD1 as customerActivity, customerOrdersDataD1 as customerOrdersData, customerPaymentCardsD1 as customerPaymentCards, customerPaymentTableD1 as customerPaymentTable, customerReferralsD1 as customerReferrals, customerWalletCardsD1 as customerWalletCards, customerWalletRowsD1 as customerWalletRows } from "@/lib/customers/customer-tabs.page-data.d1";
import { formatEpoch } from "@/lib/format/datetime";
import { REFERRAL_STATUS } from "@/lib/referrals/status";
import { CUSTOMER_ACTIVITY_FACETS } from "../../orders/[id]/activity-facets";
import { OrderActivityLog } from "../../orders/[id]/order-activity-log";
import { PaymentsTable } from "../../payments/payments-table";
import { CustomerOrdersTable } from "./customer-orders-table";
import { CustomerWalletTable } from "./wallet/customer-wallet-table";

type Loaded<F extends (...args: never[]) => unknown> = NonNullable<Awaited<ReturnType<F>>>;

export function CustomerActivityView({ rows }: { rows: Loaded<typeof customerActivity> }) {
  return (
    <SectionCard title="Activity" subtitle="Every change on this customer's orders and account, by staff, the customer or the system.">
      <OrderActivityLog activities={rows} facets={CUSTOMER_ACTIVITY_FACETS} />
    </SectionCard>
  );
}

export function CustomerReferralsView({ data: { referral, earned, timezone } }: { data: Loaded<typeof customerReferrals> }) {
  return (
    <>
      <SectionCard title="Referral">
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Their referral code</dt>
            <dd className="font-mono font-medium">{referral.code ?? "Not made yet (made when they open Refer)"}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-muted-foreground">Referred by</dt>
            <dd className="font-medium">
              {referral.referredBy ? (
                <Link href={`/dashboard/customers/${referral.referredBy.publicId}/referrals`} className="underline-offset-2 hover:underline">
                  {referral.referredBy.name || "Customer"}
                </Link>
              ) : "No one"}
            </dd>
          </div>
          {earned != null && (
            <div className="flex flex-col gap-1">
              <dt className="text-muted-foreground">Coins earned from friends</dt>
              <dd className="tabular-nums font-medium">{earned}</dd>
            </div>
          )}
        </dl>
      </SectionCard>

      <SectionCard title="Friends referred" subtitle={earned == null ? "Each friend who joined with their code." : "Each friend who joined with their code, and the coins each side got."}>
        {referral.friends.length === 0 ? (
          <EmptyState
            icon={GiftIcon}
            message={referral.code ? `No friends yet. They can share code ${referral.code} from Refer in their app.` : "No friends yet. Their code appears once they open Refer in their app."}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Friend</TableHead>
                <TableHead>Status</TableHead>
                {earned != null && <TableHead className="text-right">Friend coins</TableHead>}
                {earned != null && <TableHead className="text-right">Their coins</TableHead>}
                <TableHead>Joined</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {referral.friends.map((f) => (
                <TableRow key={f.publicId}>
                  <TableCell>
                    <Link href={`/dashboard/customers/${f.publicId}`} className="font-medium underline-offset-2 hover:underline">{f.name || "Customer"}</Link>
                  </TableCell>
                  <TableCell><Badge variant={REFERRAL_STATUS[f.status].variant}>{REFERRAL_STATUS[f.status].label}</Badge></TableCell>
                  {earned != null && <TableCell numeric className="text-right tabular-nums">{f.friendCoins}</TableCell>}
                  {earned != null && <TableCell numeric className="text-right tabular-nums">{f.referrerCoins}</TableCell>}
                  <TableCell numeric className="text-muted-foreground whitespace-nowrap tabular-nums">{formatEpoch(f.joinedAt, { mode: "date", timeZone: timezone })}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </>
  );
}

export function CustomerOrdersView({ data, summary, payments }: { data: Loaded<typeof customerOrdersData>; summary?: ReactNode; payments?: ReactNode }) {
  const { activeOnly, orders, live, changes } = data;
  return (
    <>
      {summary}
      <SectionCard title={activeOnly ? "Active orders" : "Orders"}>
        <CustomerOrdersTable orders={orders} />
      </SectionCard>

      {/* Where tiffins actually go: each live plan's address (it follows the default saved
          address), then single days re-addressed on the calendar. */}
      <SectionCard title="Delivery addresses" subtitle="Plans follow the default saved address. A change applies from the next delivery whose cutoff hasn't passed.">
        <div className="flex flex-col gap-4">
          {live.length === 0 ? (
            <p className="text-muted-foreground text-sm">No live plans.</p>
          ) : (
            <ul className="divide-y text-sm">
              {live.map((o) => (
                <li key={o.publicId} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <Link href={`/dashboard/orders/${o.publicId}`} className="font-medium underline-offset-2 hover:underline">
                    {o.deploymentId}
                  </Link>
                  <div className="min-w-0 sm:text-right">
                    <p className="font-medium">{o.address}</p>
                    {o.instructions && <p className="text-muted-foreground text-xs">{o.instructions}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">One-day changes</h3>
            {changes.length === 0 ? (
              <p className="text-muted-foreground text-sm">None. Every upcoming delivery goes to its plan&apos;s address.</p>
            ) : (
              <ul className="divide-y text-sm">
                {changes.map((c) => (
                  <li key={c.deliveryPublicId} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <p className="font-medium">{c.day}</p>
                      <Link href={`/dashboard/orders/${c.orderPublicId}`} className="text-muted-foreground text-xs underline-offset-2 hover:underline">
                        {c.deploymentId}
                      </Link>
                    </div>
                    <div className="min-w-0 sm:text-right">
                      <p className="font-medium">{c.address}</p>
                      <p className="text-muted-foreground text-xs">
                        {c.fullName ? `For ${c.fullName} · ` : ""}instead of {c.insteadOf}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </SectionCard>
      {payments}
    </>
  );
}

const PAYMENT_ICONS = { paid: CreditCardIcon, outstanding: CircleAlertIcon, refunded: Undo2Icon, delivered: TruckIcon };

export function CustomerPaymentCardsView({ cards }: { cards: Loaded<typeof customerPaymentCards> }) {
  return <StatCards items={cards.map(({ key, ...card }) => ({ ...card, icon: PAYMENT_ICONS[key] }))} cols={4} />;
}

export function CustomerPaymentsSection({ id, search, children }: { id: string; search: Record<string, string | undefined>; children: ReactNode }) {
  // The export follows the filters open in the table; paging doesn't apply to a download.
  const exportQs = new URLSearchParams(Object.entries(search).filter((e): e is [string, string] => e[1] != null && e[0] !== "page" && e[0] !== "size"));
  return (
    <SectionCard
      title="Payments"
      action={
        <Button variant="outline" render={<a href={`/api/customers/${id}/payments/export?${exportQs}`} download />}>
            <DownloadIcon />
            Export
          </Button>
      }
    >
      {children}
    </SectionCard>
  );
}

export function CustomerPaymentsTableView({ table }: { table: Loaded<typeof customerPaymentTable> }) {
  return <PaymentsTable scope="customer" {...table} />;
}

const WALLET_ICONS = { balance: CoinsIcon, redeemed: TrendingDownIcon, value: BanknoteIcon, earned: TrendingUpIcon, last: CalendarClockIcon };

export function CustomerWalletCardsView({ cards }: { cards: Loaded<typeof customerWalletCards> }) {
  return <StatCards items={cards.map(({ key, ...card }) => ({ ...card, icon: WALLET_ICONS[key] }))} />;
}

export function CustomerWalletLedger({ children }: { children: ReactNode }) {
  return (
    <SectionCard title="Wallet ledger" subtitle="Every coin earned, redeemed or given to this customer.">
      {children}
    </SectionCard>
  );
}

export function CustomerWalletTableView({ data: { sources, ...table } }: { data: Loaded<typeof customerWalletRows> }) {
  const spec: FacetDef[] = [
    { kind: "select", field: "source", label: "Source", options: sources },
    { kind: "select", field: "direction", label: "Direction", options: [{ value: "credit", label: "Credit" }, { value: "debit", label: "Debit" }] },
    { kind: "search", fields: ["memo", "source"] },
  ];
  return <CustomerWalletTable spec={spec} {...table} />;
}
