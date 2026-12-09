import { createFileRoute } from "@tanstack/react-router";
import { HomeView } from "@/components/marketing/home-view";
import { SectionFallback } from "@/components/marketing/section-fallback";
import { SITE_NAME, SITE_PITCH, SITE_TAGLINE } from "@/lib/brand";
import { calendarSearch } from "@/lib/marketing/calendar-search";
import { pageHead } from "@/lib/marketing/page-head";
import { loadHome } from "../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/")({
  validateSearch: calendarSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadHome({ data: deps }),
  head: () => pageHead({ title: `${SITE_NAME} · ${SITE_TAGLINE}`, description: SITE_PITCH, path: "/" }),
  pendingComponent: () => <SectionFallback height={640} label="Loading" />,
  component: function HomePage() {
    return <HomeView {...Route.useLoaderData()} />;
  },
});
