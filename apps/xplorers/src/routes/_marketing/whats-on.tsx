import { createFileRoute } from "@tanstack/react-router";
import { SectionFallback } from "@/components/marketing/section-fallback";
import { WhatsOnView } from "@/components/marketing/whats-on-view";
import { SITE_NAME } from "@/lib/brand";
import { calendarSearch } from "@/lib/marketing/calendar-search";
import { pageHead } from "@/lib/marketing/page-head";
import { loadWhatsOn } from "../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/whats-on")({
  validateSearch: calendarSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadWhatsOn({ data: deps }),
  head: () =>
    pageHead({
      title: `What's On · ${SITE_NAME}`,
      description: "Every published session at Xplorers.Life. Book a seat for each child.",
      path: "/whats-on",
    }),
  pendingComponent: () => <SectionFallback height={640} label="Loading" />,
  component: function WhatsOnPage() {
    return <WhatsOnView {...Route.useLoaderData()} />;
  },
});
