import type { CSSProperties } from "react";
import type { SessionDayGroup } from "@/lib/sessions/format";
import { bookHref } from "@/lib/sessions/book-href";
import { Button, SectionHeading } from "@/components/marketing/ui";
import { SessionList } from "@/components/marketing/session-list";

export function HomeSessions({ groups, signedIn }: { groups: SessionDayGroup[]; signedIn: boolean }) {
  return (
    <section id="availability" className="xl-wrap xl-section" style={{ "--pt": "48px" } as CSSProperties}>
      <div className="xl-panel xl-stack">
        <SectionHeading
          eyebrow="Open for booking"
          title="Seats this week."
          size="md"
          lede="Published sessions with spots left. Book a seat for each child, or ask us about a private session."
        />
        {groups.length === 0 ? (
          <p className="xl-body">
            New sessions are on their way. Private sessions run Monday to Saturday by arrangement, so just ask.
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.key}>
              <h3 className="xl-day-label">{group.tape}</h3>
              <SessionList
                rows={group.rows}
                action={(row) => (
                  <Button size="xs" variant="secondary" href={bookHref(row.publicId, signedIn)}>
                    {row.remaining > 0 ? "Book" : "Details"}
                  </Button>
                )}
              />
            </div>
          ))
        )}
        <div className="xl-row">
          <Button href="/whats-on" icon="arrow-right">
            See the full calendar
          </Button>
          <Button href="/contact" variant="secondary">
            Ask about a private session
          </Button>
        </div>
      </div>
    </section>
  );
}
