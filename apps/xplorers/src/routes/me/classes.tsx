import { createFileRoute } from "@tanstack/react-router";
import { MyClassesView } from "@/app/(customer)/me/classes/classes-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeClasses } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/classes")({
  validateSearch: (s: Record<string, unknown>) => ({ booked: typeof s.booked === "string" ? s.booked : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeClasses({ data: deps }),
  pendingComponent: PageSkeleton,
  component: function MeClasses() {
    return <MyClassesView {...Route.useLoaderData()} />;
  },
});
