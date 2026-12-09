import { createFileRoute } from "@tanstack/react-router";
import { ExternalLinkIcon, StarIcon } from "lucide-react";
import Link from "@/lib/web/link";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import Loading from "@/app/(dashboard)/dashboard/settings/google-reviews/loading";
import { PlaceIdForm } from "@/app/(dashboard)/dashboard/settings/google-reviews/place-id-form";
import { RetryButton } from "@/app/(dashboard)/dashboard/settings/google-reviews/retry-button";
import { PageHeader, SectionCard } from "@/components/ds";
import { AdminNotice } from "@/components/ds/admin-notice";
import { GOOGLE_SETTINGS_HREF } from "@/lib/google/plugin";
import { writeReviewUrl } from "@foundry/google-reviews";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { loadGoogleReviews } from "../../../lib/settings-misc.fns";

const PUBLIC_SPOTS = [
  { href: "/", label: "Home: rating under the hero and the reviews section" },
  { href: "/reviews", label: "Reviews page" },
  { href: "/pricing", label: "Pricing" },
  { href: "/locations", label: "Locations" },
];

function Stars({ value }: { value: number }) {
  const filled = Math.round(value);
  return (
    <span className="text-primary flex items-center gap-0.5" role="img" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} aria-hidden className={n <= filled ? "size-3.5 fill-current" : "size-3.5 opacity-30"} />
      ))}
    </span>
  );
}

function ReviewsPreview({ placeId, summary }: { placeId: string; summary: Awaited<ReturnType<typeof loadGoogleReviews>>["summary"] }) {
  if (!summary) {
    return (
      <AdminNotice tone="danger" title="Google returned nothing for this listing" action={<RetryButton />}>
        Check the Place ID, and that Places API (New) is enabled for the connected Google project.
      </AdminNotice>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{summary.rating.toFixed(1)}</span>
        <div className="flex flex-col gap-0.5">
          <Stars value={summary.rating} />
          <span className="text-muted-foreground text-xs tabular-nums">{summary.total} reviews on Google</span>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" render={<a href={writeReviewUrl(placeId)} target="_blank" rel="noreferrer" />}>Review link<ExternalLinkIcon data-icon="inline-end" /></Button>
          {summary.attributionUrl ? (
            <Button variant="outline" size="sm" render={<a href={summary.attributionUrl} target="_blank" rel="noreferrer" />}>Open listing<ExternalLinkIcon data-icon="inline-end" /></Button>
          ) : null}
        </div>
      </div>

      {summary.reviews.length === 0 ? (
        <p className="text-muted-foreground text-sm">Google has a rating for this listing but no written reviews to show yet.</p>
      ) : (
        <ul className="divide-border flex flex-col divide-y">
          {summary.reviews.map((r, i) => (
            <li key={`${r.author}-${i}`} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{r.author}</span>
                <Stars value={r.rating} />
                {r.relativeTime ? <span className="text-muted-foreground text-xs">{r.relativeTime}</span> : null}
              </div>
              <p className="text-muted-foreground line-clamp-3 text-sm">{r.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const Route = createFileRoute("/dashboard/settings/google-reviews")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  preload: false,
  loader: ({ deps }) => loadGoogleReviews({ data: deps.site }),
  pendingComponent: Loading,
  component: GoogleReviews,
});

function GoogleReviews() {
  const { site, hasAccess, placeId, summary } = Route.useLoaderData();
  return (
    <div className="grid gap-6">
      <PageHeader icon={StarIcon} title="Google Reviews" subtitle="Show your Google rating and reviews on the public site." />
      <SitePicker site={site} href="/dashboard/settings/google-reviews" />

      {!hasAccess ? (
        <AdminNotice
          tone="warning"
          title="No access to Google Places"
          action={<Button variant="outline" size="sm" render={<Link href={GOOGLE_SETTINGS_HREF} />}>Connect Google</Button>}
        >
          Connect a Google project. Reviews cannot load until then.
        </AdminNotice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          title="Business listing"
          subtitle="The Google Maps listing whose rating and reviews appear on the site."
          action={placeId ? <Badge variant="success">Connected</Badge> : <Badge variant="warning">Not connected</Badge>}
        >
          <PlaceIdForm placeId={placeId} disabled={!hasAccess} site={site} />
        </SectionCard>

        <SectionCard title="Where reviews show" subtitle="Each spot hides itself until Google returns reviews.">
          <ul className="flex flex-col gap-2">
            {PUBLIC_SPOTS.map((s) => (
              <li key={s.href}>
                <Link href={s.href} target="_blank" className="text-sm underline-offset-4 transition-colors hover:text-primary hover:underline">
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </SectionCard>
      </div>

      <SectionCard title="What Google returns" subtitle="Google sends the overall rating and up to 5 reviews it picks. They refresh at most once a day; Save and test pulls them now.">
        {!placeId || !hasAccess ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-muted-foreground text-sm">No listing connected yet. Add your Place ID to see the rating and reviews here.</p>
            {hasAccess ? (
              <Button variant="outline" size="sm" render={<a href="#place-id" />}>Add a Place ID</Button>
            ) : null}
          </div>
        ) : (
          <ReviewsPreview placeId={placeId} summary={summary} />
        )}
      </SectionCard>

      <SectionCard
        title="Google Business account"
        subtitle="Sign in with the Google account that manages the listing to see every review and reply from here."
        action={<Badge variant="info">Needs Google approval</Badge>}
      >
        <p className="text-muted-foreground text-sm">
          This uses the Google Business Profile API. Google has to approve API access for our project first. Until then, the
          Place ID above covers the rating and the 5 reviews on the site.
        </p>
      </SectionCard>
    </div>
  );
}
