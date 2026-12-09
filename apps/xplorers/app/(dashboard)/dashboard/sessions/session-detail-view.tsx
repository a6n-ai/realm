import Link from "next/link";
import { CalendarDaysIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import type { sessionDetailPageData } from "@/lib/studio/sessions.page-data";
import { CancelBookingButton } from "./cancel-booking-button";
import { PaymentReviewButtons } from "./payment-review-buttons";
import { SessionEdit } from "./session-edit";
import { SessionRowActions } from "./session-row-actions";

export function SessionDetailView({ publicId, classPublicId, title, subtitle, clock, occursOn, remaining, capacity, published, location, canWrite, canCancel, edit, bookings, payments }: Awaited<ReturnType<typeof sessionDetailPageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={CalendarDaysIcon}
        title={title}
        subtitle={subtitle}
        actions={canWrite ? <SessionRowActions publicId={publicId} canWrite={canWrite} showView={false} /> : null}
      />
      <SectionCard title="Session">
        <dl className="grid max-w-xl gap-4 text-sm sm:grid-cols-2">
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Class</dt>
            <dd>
              <Link href={`/dashboard/classes/${classPublicId}`} className="underline-offset-4 hover:underline">
                {title}
              </Link>
            </dd>
          </div>
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Date</dt>
            <dd className="tabular-nums">{occursOn}</dd>
          </div>
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Time</dt>
            <dd>{clock}</dd>
          </div>
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Seats</dt>
            <dd className="tabular-nums">
              {remaining} left of {capacity}
            </dd>
          </div>
          <div className="grid gap-1">
            <dt className="text-muted-foreground">Status</dt>
            <dd>
              <Badge variant={published ? "default" : "outline"}>{published ? "Published" : "Draft"}</Badge>
            </dd>
          </div>
          {location ? (
            <div className="grid gap-1">
              <dt className="text-muted-foreground">Location</dt>
              <dd>{location}</dd>
            </div>
          ) : null}
        </dl>
        <Button variant="outline" size="sm" className="mt-6" render={<Link href={`/dashboard/sessions/new?class=${classPublicId}`} />}>Schedule another day</Button>
      </SectionCard>
      {edit ? (
        <SectionCard title="Edit session">
          <SessionEdit {...edit} />
        </SectionCard>
      ) : null}
      {bookings.length > 0 ? (
        <SectionCard title="Bookings">
          <ul className="divide-border divide-y text-sm">
            {bookings.map((b) => (
              <li key={b.publicId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">{b.family}</p>
                  {b.children.length ? <p>{b.children.join(", ")}</p> : null}
                  <p className="text-muted-foreground">
                    {b.publicId} · {b.seats} seat{b.seats === 1 ? "" : "s"} · {b.status}
                    {b.paymentStatus ? ` · payment ${b.paymentStatus.replaceAll("_", " ")}` : ""}
                  </p>
                </div>
                {canCancel && b.status !== "cancelled" ? <CancelBookingButton bookingPublicId={b.publicId} /> : null}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
      {payments.length > 0 ? (
        <SectionCard title="Payments">
          <ul className="divide-border divide-y text-sm">
            {payments.map((pay) => (
              <li key={pay.publicId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">
                    {pay.currency} {pay.amount} · {pay.method}
                    {pay.discountTotal ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · {pay.discountLabel} −{pay.discountTotal}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground">
                    {pay.bookingPublicId} · {pay.seats} seat{pay.seats === 1 ? "" : "s"} · {pay.status}
                  </p>
                </div>
                {canWrite ? <PaymentReviewButtons publicId={pay.publicId} status={pay.status} /> : null}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
    </PageShell>
  );
}
