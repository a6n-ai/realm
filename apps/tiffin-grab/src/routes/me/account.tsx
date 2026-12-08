import { createFileRoute } from "@tanstack/react-router";
import { AccountView } from "@/components/customer/account/account-view";
import { OrbLoading } from "@/components/customer/orb-loading";
import { loadAccountPage } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/account")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ section: search.section }),
  preload: false,
  loader: ({ deps }) => loadAccountPage({ data: deps }),
  pendingComponent: OrbLoading,
  component: function Account() {
    return <AccountView data={Route.useLoaderData()} />;
  },
});
