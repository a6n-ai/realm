import Link from "@/lib/web/link";
import { Badge } from "@/components/reui/badge";
import { Button } from "@foundry/ui/button";
import { humanDate } from "@/lib/deliveries/view";
import { isClosedTrack } from "@/lib/renewals/status";
import type { NextRenewalRow } from "@/lib/renewals/next-renewal.service.d1";
import type { RenewalListRow } from "@/lib/renewals/renewals.page-data.d1";
import { NextItemEmpty } from "@/components/dashboard/next-item/next-item-parts";
import { ReasonBadge } from "@/components/dashboard/next-item/reason-badge";
import { RecommendationGrid, type RecommendationItem, type RecommendationOwner } from "@/components/dashboard/next-item/recommendation-grid";
import { TrackStatusMenu } from "../renewals/_track/track-status";
import { NextRenewalActions } from "./next-renewal-actions";

type Row = RenewalListRow & Pick<NextRenewalRow, "reason">;

export type NextRenewalsGridProps = {
  rows: Row[];
  toAct: number;
  owner: RecommendationOwner;
  today: string;
  viewAllHref: string;
  error?: string;
};

const openHref = (row: Row) => (row.customerPublicId ? `/dashboard/inquiries/renewals/${row.customerPublicId}` : `/dashboard/orders/${row.orderPublicId}`);

function reasonBadge(row: Row, today: string) {
  if (row.reason === "overdue") return <ReasonBadge variant="destructive-light">Follow-up overdue</ReasonBadge>;
  if (row.reason === "due") return <ReasonBadge variant="warning-light">Due today</ReasonBadge>;
  if (!row.lastTiffin) return <ReasonBadge variant="secondary">No tiffins</ReasonBadge>;
  return row.lastTiffin >= today ? (
    <ReasonBadge variant="secondary">Ends {humanDate(row.lastTiffin)}</ReasonBadge>
  ) : (
    <ReasonBadge variant="destructive-light">Lapsed {humanDate(row.lastTiffin)}</ReasonBadge>
  );
}

export function NextRenewalsGrid({ rows, toAct, owner, today, viewAllHref, error }: NextRenewalsGridProps) {
  const items: RecommendationItem[] = rows.map((row) => ({
    key: row.orderPublicId,
    name: row.customerName,
    href: openHref(row),
    reason: (
      <>
        {row.trial ? <Badge variant="secondary">Trial</Badge> : null}
        {reasonBadge(row, today)}
        {row.phone ? null : <span> · No phone</span>}
      </>
    ),
    status: row.customerPublicId ? <TrackStatusMenu orderPublicId={row.orderPublicId} customerPublicId={row.customerPublicId} status={row.track} source={row.trackSource} /> : null,
    actions: (
      <NextRenewalActions
        orderPublicId={row.orderPublicId}
        customerPublicId={row.customerPublicId}
        name={row.customerName}
        phone={row.phone}
        closed={isClosedTrack(row.track)}
      />
    ),
  }));
  return (
    <RecommendationGrid
      title="Next renewals"
      owner={owner}
      toAct={toAct}
      viewAllHref={viewAllHref}
      items={items}
      error={error}
      empty={
        <NextItemEmpty title="No renewals need attention.">
          <Button variant="outline" size="sm" render={<Link href={viewAllHref} prefetch={false} />}>To renew</Button>
        </NextItemEmpty>
      }
    />
  );
}
