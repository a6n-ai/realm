import Link from "next/link";
import { CalendarDaysIcon } from "lucide-react";
import { EmptyState, PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { BookingRow } from "@/components/customer/classes/booking-row";
import { ClassCard } from "@/components/marketing/class-card";
import type { classesPageData } from "@/lib/customer/classes.page-data";

export function MyClassesView({ justBooked, upcoming, past, classes, timeZone }: Awaited<ReturnType<typeof classesPageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={CalendarDaysIcon}
        title="My classes"
        subtitle="Upcoming sessions and your class history."
        actions={<Button size="sm" render={<Link href="/me/book" />}>Book a class</Button>}
      />

      {justBooked ? (
        <p role="status" className="bg-secondary text-secondary-foreground rounded-2xl p-4 text-sm font-medium">
          You&apos;re booked in. See you there!
        </p>
      ) : null}

      <SectionCard title="Upcoming">
        {upcoming.length === 0 ? (
          <EmptyState
            icon={CalendarDaysIcon}
            message="No upcoming classes. Pick one below to book."
            action={<Button render={<Link href="/me/book" />}>Book a class</Button>}
          />
        ) : (
          <ul className="divide-border divide-y">
            {upcoming.map((booking) => (
              <BookingRow key={booking.publicId} booking={booking} timeZone={timeZone} />
            ))}
          </ul>
        )}
      </SectionCard>

      {classes.length ? (
        <section className="flex flex-col gap-3" aria-labelledby="book-a-class">
          <h2 id="book-a-class" className="text-base font-semibold">
            Book a class
          </h2>
          <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {classes.map((c) => (
              <ClassCard key={c.publicId} item={c} href={`/me/book?class=${c.publicId}`} />
            ))}
          </div>
        </section>
      ) : null}

      <SectionCard title="Past">
        {past.length === 0 ? (
          <p className="text-muted-foreground text-sm">No past classes yet.</p>
        ) : (
          <ul className="divide-border divide-y">
            {past.map((booking) => (
              <BookingRow key={booking.publicId} booking={booking} timeZone={timeZone} />
            ))}
          </ul>
        )}
      </SectionCard>
    </PageShell>
  );
}
