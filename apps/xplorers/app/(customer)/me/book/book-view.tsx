import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@foundry/ui/button";
import { SessionsCalendar } from "@/components/calendar/sessions-calendar";
import { BookHeader } from "@/components/customer/book/book-header";
import { BookingWizard } from "@/components/customer/book/booking-wizard";
import { ClassCard } from "@/components/marketing/class-card";
import type { bookPageData } from "@/lib/customer/book.page-data";
import { formatSessionDay, formatSessionTime } from "@/lib/sessions/format";

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <BookHeader step={1} back="/me/classes" />
      <div className="bg-card flex flex-col gap-3 rounded-2xl border p-5">
        <h1 className="text-lg font-semibold">{title}</h1>
        <div className="text-muted-foreground text-sm">{children}</div>
        <Button className="h-11" render={<Link href="/me/book" />}>See classes</Button>
      </div>
    </div>
  );
}

export function BookView(data: Awaited<ReturnType<typeof bookPageData>>) {
  if (data.kind === "notice") {
    switch (data.notice) {
      case "closed":
        return <Notice title="This session isn't open for booking">It may be full, finished or cancelled. Pick another day.</Notice>;
      case "enquiry":
        return (
          <Notice title="This class is by enquiry only">
            <Link href={`/contact?class=${encodeURIComponent(data.classTitle)}`} className="underline">Get in touch</Link> and we&apos;ll arrange it.
          </Notice>
        );
      case "no-price":
        return <Notice title="Online booking isn't available for this session">Prices for it aren&apos;t set yet. Ask us and we&apos;ll help.</Notice>;
      case "full":
        return <Notice title="This day is fully booked">Every time on this day is taken. Pick another day.</Notice>;
    }
  }

  if (data.kind === "wizard") {
    const { kind: _kind, occurrencePublicId, ...wizard } = data;
    return <BookingWizard key={occurrencePublicId} {...wizard} />;
  }

  if (data.kind === "pick") {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
        <BookHeader step={1} back="/me/classes" />
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight">Pick a class</h1>
        {data.classes.length === 0 ? (
          <p className="text-muted-foreground text-sm">No classes are open for booking right now. Check back soon.</p>
        ) : (
          <div className="grid auto-rows-fr gap-3 sm:grid-cols-2">
            {data.classes.map((c) => (
              <ClassCard key={c.publicId} item={c} href={`/me/book?class=${c.publicId}`} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <BookHeader step={2} back="/me/book" />
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight">{data.title}</h1>
        <p className="text-muted-foreground text-sm">Pick a day to book.</p>
      </div>
      <ul className="flex flex-col gap-2 md:hidden">
        {data.upcoming.length === 0 ? <li className="text-muted-foreground text-sm">No open dates coming up.</li> : null}
        {data.upcoming.map((r) => (
          <li key={r.publicId}>
            <Link
              href={`/me/book?session=${r.publicId}`}
              className="bg-card flex min-h-14 items-center justify-between gap-3 rounded-2xl border p-3 transition-colors active:bg-secondary"
            >
              <span className="font-medium">
                {formatSessionDay(r.startsAt, data.timeZone)} · {formatSessionTime(r.startsAt, data.timeZone)}
              </span>
              <span className="text-muted-foreground text-sm">{r.remaining > 0 ? `${r.remaining} left` : "Full"}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <SessionsCalendar
          sessions={data.sessions}
          defaultView="week"
          defaultDate={data.defaultDate}
          timeZone={data.timeZone}
          from={data.from}
          to={data.to}
          target="book"
        />
      </div>
    </div>
  );
}
