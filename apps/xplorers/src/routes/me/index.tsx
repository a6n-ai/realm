import { createFileRoute } from "@tanstack/react-router";
import { CompassIcon } from "lucide-react";
import { HomeView } from "@/app/(customer)/me/home-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeHome } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/")({
  loader: () => loadMeHome(),
  pendingComponent: () => <PageSkeleton icon={CompassIcon} title="Overview" subtitle="Your week — next class, open seats, and shortcuts." layout="cards" />,
  component: function MeHome() {
    return <HomeView {...Route.useLoaderData()} />;
  },
});
