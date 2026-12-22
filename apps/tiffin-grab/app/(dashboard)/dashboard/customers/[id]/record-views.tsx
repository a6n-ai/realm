import Link from "@/lib/web/link";
import { ActivityIcon, CalendarClockIcon, CoinsIcon, CreditCardIcon, MapPinIcon, PackageIcon, RefreshCwIcon, UsersIcon, WalletIcon } from "lucide-react";
import { formatMoney } from "@foundry/commons";
import { Badge } from "@foundry/ui/badge";
import { Skeleton } from "@foundry/ui/skeleton";
import { BreadcrumbLabel } from "@/components/dashboard/app-breadcrumbs";
import { AdminContactForm } from "@/components/dashboard/admin-contact-form";
import { StatCards, StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { EmptyState, PageHeader, SectionCard } from "@/components/ds";
import type { customerHeaderDataD1 as customerHeaderData, customerOverviewDataD1 as customerOverviewData } from "@/lib/customers/customer-record.page-data.d1";
import { formatEpoch } from "@/lib/format/datetime";
import type { renewalCustomerPageDataD1 as renewalCustomerPageData } from "@/lib/renewals/renewals.page-data.d1";
import { RenewalActions, RenewalSections } from "../../renewals/customers/[id]/renewal-body";
import { AdjustCoins } from "./adjust-coins";
import { AttachReferral } from "./attach-referral";
import { CustomerInquiriesTable } from "./customer-inquiries-table";
import { ResendInviteButton } from "./resend-invite-button";

const ICONS = { orders: PackageIcon, active: ActivityIcon, spend: WalletIcon, coins: CoinsIcon, last: CalendarClockIcon };

export function CustomerHeaderView({ data }: { data: Awaited<ReturnType<typeof customerHeaderData>> }) {
  return (
    <>
      <BreadcrumbLabel segment={data.publicId} label={data.title} />
      <PageHeader
        icon={UsersIcon}
        title={data.title}
        subtitle={data.contact || undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            {data.canInvite ? <ResendInviteButton email={data.email} /> : null}
            {data.give ? <AdjustCoins customerPublicId={data.publicId} balance={data.give.balance} who={data.give.who} /> : null}
            {data.give ? <AttachReferral customerPublicId={data.publicId} /> : null}
          </div>
        }
      />
      <StatCards items={data.cards.map(({ key, ...card }) => ({ ...card, icon: ICONS[key] }))} />
    </>
  );
}

export function CustomerHeaderSkeleton() {
  return (
    <>
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-lg" />
        <Skeleton className="h-8 w-48" />
      </div>
      <StatCardsSkeleton count={5} />
    </>
  );
}

export function CustomerOverviewView({ data }: { data: Awaited<ReturnType<typeof customerOverviewData>> }) {
  const { payment, contact, inquiries } = data;
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {payment && (
          <SectionCard title="Payment">
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground flex items-center gap-2">
                  <CreditCardIcon className="size-4" /> Total paid
                </dt>
                <dd className="tabular-nums font-medium">{formatMoney(payment.totalPaid)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Pending verification</dt>
                <dd className="tabular-nums font-medium">{payment.pendingCount}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Last method</dt>
                <dd className="font-medium capitalize">{payment.lastMethod ?? "—"}</dd>
              </div>
            </dl>
          </SectionCard>
        )}

        <SectionCard title="Account">
          <dl className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Customer since</dt>
              <dd className="font-medium">{formatEpoch(data.createdAt, { mode: "date", timeZone: data.timezone })}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground flex shrink-0 items-center gap-2">
                <MapPinIcon className="size-4" /> Address
              </dt>
              <dd className="text-right font-medium">{data.address || "—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Locale</dt>
              <dd className="font-medium uppercase">{data.locale}</dd>
            </div>
          </dl>
        </SectionCard>
      </div>

      {contact && (
        <SectionCard title="Contact" subtitle="Edit the email and phone on file.">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant={contact.emailVerified ? "secondary" : "outline"}>
                Email {contact.emailVerified ? "verified" : "unverified"}
              </Badge>
            </div>
            <AdminContactForm userId={data.publicId} email={contact.email ?? ""} phone={contact.phone ?? ""} />
          </div>
        </SectionCard>
      )}

      {inquiries && (
        <SectionCard title="Inquiries">
          <CustomerInquiriesTable inquiries={inquiries} />
        </SectionCard>
      )}
    </>
  );
}

export function CustomerRenewalsView({ id, page }: { id: string; page: Awaited<ReturnType<typeof renewalCustomerPageData>> }) {
  if (!page) {
    return (
      <EmptyState
        icon={RefreshCwIcon}
        message="No plans yet. Renewals show once this customer has a plan."
        action={<Link href={`/dashboard/customers/${id}/orders`} className="text-sm font-medium underline-offset-2 hover:underline">See orders</Link>}
      />
    );
  }
  const { data, renewUrl, canGive, ...sections } = page;
  return (
    <>
      {/* Adjust coins already sits in the page header, so no second coins button here. */}
      <RenewalActions data={data} renewUrl={renewUrl} isAdmin={canGive} giveCoins={false} />
      <RenewalSections data={data} {...sections} />
    </>
  );
}
