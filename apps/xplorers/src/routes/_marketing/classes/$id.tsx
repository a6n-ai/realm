import { createFileRoute } from "@tanstack/react-router";
import { ClassView } from "@/components/marketing/class-view";
import { SectionFallback } from "@/components/marketing/section-fallback";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";
import { loadClass } from "../../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/classes/$id")({
  loader: ({ params }) => loadClass({ data: params.id }),
  head: ({ loaderData, params }) =>
    pageHead({
      title: `${loaderData?.item.title ?? "Class"} · ${SITE_NAME}`,
      description: loaderData?.item.summary || "A class at Xplorers.Life. Pick a date and book a seat.",
      path: `/classes/${params.id}`,
    }),
  pendingComponent: () => <SectionFallback height={640} label="Loading class" />,
  component: function ClassPage() {
    return <ClassView {...Route.useLoaderData()} />;
  },
});
