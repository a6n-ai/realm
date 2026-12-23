import { createFileRoute } from "@tanstack/react-router";
import { FriendsView } from "@/app/(customer)/me/friends/friends-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeFriends } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/friends")({
  loader: () => loadMeFriends(),
  pendingComponent: PageSkeleton,
  component: function MeFriends() {
    return <FriendsView {...Route.useLoaderData()} />;
  },
});
