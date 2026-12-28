import Link from "@/lib/web/link";
import { Skeleton } from "@foundry/ui/skeleton";
import { Badge } from "@/components/reui/badge";
import { Panel } from "@foundry/ui/admin/panel";
import { StageBadge } from "@/components/ds";
import { formatEpoch } from "@/lib/format/datetime";
import type { OrderInquiryCardData } from "@/lib/orders/order-inquiry-card.page-data.d1";
import { trackLabel } from "@/lib/renewals/status";

const link = "text-primary text-sm underline-offset-2 hover:underline";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function OrderInquiryCardView({ data, orderPublicId, timezone }: { data: OrderInquiryCardData; orderPublicId: string; timezone: string }) {
  if ("failed" in data) {
    return (
      <Panel flush title="Inquiry">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-destructive">Couldn&apos;t load the inquiry.</span>
          <Link href={`/dashboard/orders/${orderPublicId}`} className={link}>Retry</Link>
        </div>
      </Panel>
    );
  }
  const { card } = data;
  if (!card) {
    return (
      <Panel flush title="Inquiry">
        <div className="flex flex-col gap-1">
          <p className="text-sm">No inquiry linked</p>
          <Link href="/dashboard/inquiries" className={link}>Open inquiries</Link>
        </div>
      </Panel>
    );
  }
  return (
    <Panel flush title="Inquiry" action={<Link href={`/dashboard/inquiries/${card.publicId}`} className={link}>Open inquiry</Link>}>
      <dl className="flex flex-col gap-2">
        <Row label="Person">{card.fullName ?? "—"}</Row>
        <Row label="Round"><Badge variant="secondary">{card.roundLabel}</Badge></Row>
        <Row label="Owner">{card.ownerName ?? "Unassigned"}</Row>
        <Row label="Lead status"><StageBadge stage={card.stage} /></Row>
        {card.renewalStatus ? <Row label="Renewal">{trackLabel(card.renewalStatus)}</Row> : null}
        {card.nextFollowUpAt != null ? <Row label="Next follow-up">{formatEpoch(card.nextFollowUpAt, { mode: "datetime", timeZone: timezone })}</Row> : null}
      </dl>
    </Panel>
  );
}

export function OrderInquiryCardSkeleton() {
  return (
    <Panel flush title="Inquiry">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </Panel>
  );
}
