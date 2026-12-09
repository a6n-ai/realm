import type { CSSProperties } from "react";
import { Users } from "lucide-react";
import { SessionList } from "@/components/marketing/session-list";
import { Button, Eyebrow, Notice, Pill, stagger } from "@/components/marketing/ui";
import { CATEGORY_LABELS } from "@/lib/sessions/format";
import { bookHref } from "@/lib/sessions/book-href";
import type { classPageData } from "@/lib/marketing/classes.page-data";

export function ClassView({ item, signedIn }: Awaited<ReturnType<typeof classPageData>>) {
  return (
    <article>
      <header className="xl-page-hero">
        <div className="xl-wrap">
          <Eyebrow dot style={stagger(0)}>
            {CATEGORY_LABELS[item.category]}
          </Eyebrow>
          <h1 className="xl-display" style={stagger(1)}>
            {item.title}
          </h1>
          {item.summary ? (
            <p className="xl-lede xl-justify" style={stagger(2)}>
              {item.summary}
            </p>
          ) : null}
          <div className="xl-row" style={stagger(3)}>
            {[item.audience, item.groupSize, item.location, item.priceLine].filter(Boolean).map((t) => (
              <Pill key={t}>{t}</Pill>
            ))}
          </div>
        </div>
      </header>
      <section className="xl-wrap xl-section xl-stack" style={{ "--gap": "28px" } as CSSProperties}>
        {item.photos.length ? (
          <ul className="xl-photos">
            {item.photos.map((url, i) => (
              <li key={url}>
                {/* Uploaded class photos, not the static marketing set. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={i === 0 ? item.title : ""} loading="lazy" />
              </li>
            ))}
          </ul>
        ) : null}
        {item.included ? (
          <div className="xl-panel xl-stack">
            <h2 className="xl-day-label">What&rsquo;s included</h2>
            <p className="xl-body xl-justify">{item.included}</p>
          </div>
        ) : null}
        <div className="xl-panel">
          <h2 className="xl-day-label">Book a date</h2>
          {item.bookingType === "enquire_only" ? (
            <div className="xl-stack">
              <p className="xl-body">Dates and pricing for this one are shared on request.</p>
              <div className="xl-row">
                <Button href={`/contact?class=${encodeURIComponent(item.title)}`}>Enquire</Button>
              </div>
            </div>
          ) : item.sessions.length ? (
            <SessionList
              rows={item.sessions}
              hidePhotos
              action={(row) => (
                <Button size="xs" variant="secondary" href={bookHref(row.publicId, signedIn)}>
                  {row.remaining > 0 ? "Book" : "Details"}
                </Button>
              )}
            />
          ) : (
            <div className="xl-stack">
              <p className="xl-body">No dates are scheduled yet. Tell us you&rsquo;re interested and we&rsquo;ll let you know.</p>
              <div className="xl-row">
                <Button href={`/contact?class=${encodeURIComponent(item.title)}`}>Ask about this class</Button>
              </div>
            </div>
          )}
        </div>
        <Notice icon={Users}>Older siblings are welcome to join too. Please share their ages when booking.</Notice>
      </section>
    </article>
  );
}
