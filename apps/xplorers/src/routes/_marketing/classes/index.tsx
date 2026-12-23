import { createFileRoute } from "@tanstack/react-router";
import { ClassesView } from "@/components/marketing/classes-view";
import { SectionFallback } from "@/components/marketing/section-fallback";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";
import { loadClasses } from "../../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/classes/")({
  loader: () => loadClasses(),
  head: () =>
    pageHead({
      title: `Classes · ${SITE_NAME}`,
      description: "Every class at Xplorers.Life, with its next dates. Pick one and book a seat.",
      path: "/classes",
    }),
  pendingComponent: () => <SectionFallback height={640} label="Loading classes" />,
  component: function ClassesPage() {
    return <ClassesView {...Route.useLoaderData()} />;
  },
});
