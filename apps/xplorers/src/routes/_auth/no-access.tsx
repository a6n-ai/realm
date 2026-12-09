import { createFileRoute, redirect } from "@tanstack/react-router";
import { NoAccessView } from "@/app/(auth)/no-access/no-access-view";
import { loadNoAccess } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/no-access")({
  loader: async () => {
    const data = await loadNoAccess();
    if ("redirectTo" in data) throw redirect({ href: data.redirectTo });
    return data;
  },
  component: function NoAccess() {
    return <NoAccessView {...Route.useLoaderData()} />;
  },
});
