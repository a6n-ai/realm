import { createFileRoute } from "@tanstack/react-router";
import { HomeView } from "@/app/(customer)/me/home-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeHome } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/")({
  loader: () => loadMeHome(),
  pendingComponent: PageSkeleton,
  component: function MeHome() {
    return <HomeView {...Route.useLoaderData()} />;
  },
});
