import { createFileRoute } from "@tanstack/react-router";
import { AccountView } from "@/components/customer/account/account-view";
import { PageLoading } from "@/components/customer/page-loading";
import { loadAccountPage } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/account")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ section: search.section }),
  preload: false,
  loader: ({ deps }) => loadAccountPage({ data: deps }),
  pendingComponent: () => <PageLoading header={{ eyebrow: "Account", title: "Your", accent: "account" }} />,
  component: function Account() {
    return <AccountView data={Route.useLoaderData()} />;
  },
});
