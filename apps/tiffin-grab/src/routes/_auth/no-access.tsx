import { createFileRoute } from "@tanstack/react-router";
import { NoAccessView } from "@/components/auth/no-access-view";
import { loadNoAccess } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/no-access")({
  loader: () => loadNoAccess(),
  component: function NoAccess() {
    return <NoAccessView {...Route.useLoaderData()} />;
  },
});
