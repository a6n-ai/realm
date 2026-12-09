import Link from "next/link";
import { CalendarDaysIcon, CoinsIcon, CompassIcon, SparklesIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { BookingRow } from "@/components/customer/classes/booking-row";
import { NextUpCard } from "@/components/customer/overview/next-up-card";
import { PulseStrip } from "@/components/customer/overview/pulse-strip";
import { QuickActions } from "@/components/customer/overview/quick-actions";
import type { homePageData } from "@/lib/customer/home.page-data";
import { formatSessionDay, formatSessionTime } from "@/lib/sessions/format";

export function HomeView({ firstName, upcomingCount, attended, wallet, next, rest, toBook, timeZone, sessionsTimeZone }: Awaited<ReturnType<typeof homePageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={CompassIcon}
        title={firstName ? `Hi, ${firstName}` : "Overview"}
        subtitle="Your week — next class, open seats, and shortcuts."
        actions={<Button size="sm" render={<Link href="/whats-on" />}>See what&apos;s on</Button>}
      />

      <PulseStrip
        items={[
          { label: "Upcoming", value: upcomingCount, hint: upcomingCount === 1 ? "class" : "classes", href: "/me/classes", tone: "sky", icon: CalendarDaysIcon },
          { label: "Done", value: attended, hint: "attended", href: "/me/classes", tone: "blush", icon: SparklesIcon },
          {
            label: "Coins",
            value: wallet ? wallet.balance.toLocaleString() : "—",
            hint: wallet ? `≈ ${wallet.value}` : "wallet",
            href: "/me/wallet",
            tone: "sunshine",
            icon: CoinsIcon,
          },
        ]}
      />

      <QuickActions />

      <NextUpCard booking={next} timeZone={timeZone} />

      {rest.length > 0 ? (
        <SectionCard title="Also coming up" action={<Button size="sm" variant="outline" render={<Link href="/me/classes" />}>All classes</Button>}>
          <ul className="divide-border divide-y">
            {rest.map((booking) => (
              <BookingRow key={booking.publicId} booking={booking} timeZone={timeZone} />
            ))}
          </ul>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Open to book"
        subtitle="Seats still free on the next published sessions."
        action={<Button size="sm" variant="outline" render={<Link href="/whats-on" />}>Full calendar</Button>}
      >
        {toBook.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Nothing open right now. Check{" "}
            <Link href="/whats-on" className="font-semibold underline underline-offset-2">
              What&apos;s on
            </Link>{" "}
            later.
          </p>
        ) : (
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {toBook.map((card) => (
              <li key={card.occurrenceKey}>
                <Link href={`/whats-on?book=${card.publicId}`} className="xl-book-tile">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold tracking-tight">{card.title}</p>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {formatSessionDay(card.startsAt, sessionsTimeZone)} · {formatSessionTime(card.startsAt, sessionsTimeZone)}
                    </p>
                    <p className="text-(--xl-navy-800) mt-2 text-xs font-bold">{card.spots}</p>
                  </div>
                  <span className="bg-primary text-primary-foreground border-border inline-flex h-9 w-fit items-center rounded-[var(--radius)] border px-3 text-sm font-bold">
                    Book
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </PageShell>
  );
}
