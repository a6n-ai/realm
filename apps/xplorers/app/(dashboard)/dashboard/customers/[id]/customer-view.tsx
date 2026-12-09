import Link from "next/link";
import { ArrowLeftIcon, UserIcon } from "lucide-react";
import { formatPhone } from "@foundry/commons";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { PersonalizationAnswersList } from "@/components/personalization/personalization-answers-list";
import type { customerPageData } from "@/lib/customers/customers.page-data";
import { AdjustCoins } from "./adjust-coins";
import { CustomerBookingsTable, CustomerLedgerTable, CustomerPaymentsTable } from "./customer-tables";

/** bookings, payments and ledger are absent for a viewer without the permission: their sections do not render. */
export function CustomerView({ profile, coins, canAdjust, personalization, currency, bookings, payments, ledger, canReview }: Awaited<ReturnType<typeof customerPageData>> & { canReview?: boolean }) {
  const who = profile.name ?? profile.email ?? profile.publicId;

  return (
    <PageShell>
      <PageHeader
        icon={UserIcon}
        title={who}
        subtitle={profile.email ?? undefined}
        actions={
          <Button variant="outline" size="sm" render={<Link href="/dashboard/customers" />}>
            <ArrowLeftIcon />
            Customers
          </Button>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Profile">
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">Username</dt>
            <dd>{profile.username ? `@${profile.username}` : "—"}</dd>
            <dt className="text-muted-foreground">Email</dt>
            <dd>{profile.email ?? "—"}</dd>
            <dt className="text-muted-foreground">Phone</dt>
            <dd>{profile.phone ? formatPhone(profile.phone) : "—"}</dd>
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge variant={profile.status === "active" ? "default" : "outline"} className="capitalize">
                {profile.status}
              </Badge>
            </dd>
            <dt className="text-muted-foreground">Joined</dt>
            <dd className="tabular-nums">{profile.joinedLabel}</dd>
            <dt className="text-muted-foreground">Friends</dt>
            <dd className="tabular-nums">{profile.friendCount}</dd>
          </dl>
        </SectionCard>
        <SectionCard
          title="Coins"
          action={canAdjust && coins ? <AdjustCoins publicId={profile.publicId} balance={coins.balance} who={who} /> : undefined}
        >
          {coins ? (
            <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
              <dt className="text-muted-foreground">Balance</dt>
              <dd className="tabular-nums">
                {coins.balance} coins · {coins.value}
              </dd>
              <dt className="text-muted-foreground">On hold</dt>
              <dd className="tabular-nums">{coins.held} coins</dd>
            </dl>
          ) : (
            <p className="text-muted-foreground text-sm">Coins are off. Set a coin rate under Wallet to turn them on.</p>
          )}
        </SectionCard>
      </div>
      <SectionCard title="Personalization">
        <PersonalizationAnswersList rows={personalization} />
      </SectionCard>
      {bookings ? (
        <SectionCard title="Bookings">
          <CustomerBookingsTable currency={currency} rows={bookings} />
        </SectionCard>
      ) : null}
      {payments ? (
        <SectionCard title="Payments">
          <CustomerPaymentsTable canReview={canReview ?? false} rows={payments} />
        </SectionCard>
      ) : null}
      {ledger ? (
        <SectionCard title="Ledger">
          <CustomerLedgerTable rows={ledger} />
        </SectionCard>
      ) : null}
    </PageShell>
  );
}
