import type { CSSProperties } from "react";
import { Users } from "lucide-react";
import { PublicCalendar } from "@/components/marketing/public-calendar";
import { SessionList } from "@/components/marketing/session-list";
import { Button, Eyebrow, Notice, stagger } from "@/components/marketing/ui";
import type { SessionDayGroup } from "@/lib/sessions/format";
import { bookHref } from "@/lib/sessions/book-href";
import type { whatsOnPageData } from "@/lib/marketing/whats-on.page-data";

function SessionGroups({ groups, signedIn }: { groups: SessionDayGroup[]; signedIn: boolean }) {
  if (groups.length === 0) {
    return (
      <div className="xl-panel">
        <p className="xl-body">
          No sessions are published yet. Private sessions run Monday to Saturday by arrangement, so drop us a line.
        </p>
      </div>
    );
  }
  return groups.map((group) => (
    <div key={group.key} className="xl-panel">
      <h2 className="xl-day-label">{group.tape}</h2>
      <SessionList
        rows={group.rows}
        showDescription
        action={(row) => (
          <Button size="xs" variant="secondary" href={bookHref(row.publicId, signedIn)}>
            {row.remaining > 0 ? "Book" : "Details"}
          </Button>
        )}
      />
    </div>
  ));
}

export function WhatsOnView({ groups, signedIn, calendar }: Awaited<ReturnType<typeof whatsOnPageData>>) {
  return (
    <article>
      <header className="xl-page-hero">
        <div className="xl-wrap">
          <Eyebrow dot style={stagger(0)}>
            What&rsquo;s on
          </Eyebrow>
          <h1 className="xl-display" style={stagger(1)}>
            Find your next session.
          </h1>
          <p className="xl-lede" style={stagger(2)}>
            Every published session, week by week. Pick one to book a seat for each child. Spots update as people book.
          </p>
        </div>
      </header>
      <section className="xl-wrap xl-section xl-stack" style={{ "--gap": "28px" } as CSSProperties}>
        <PublicCalendar calendar={calendar} />
        <SessionGroups groups={groups} signedIn={signedIn} />
        <Notice icon={Users}>Older siblings are welcome to join too. Please share their ages when booking.</Notice>
      </section>
    </article>
  );
}
