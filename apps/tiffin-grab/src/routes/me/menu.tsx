import { createFileRoute } from "@tanstack/react-router";
import { MenuPageView } from "@/components/customer/meals/menu-page-view";
import { PageLoading } from "@/components/customer/page-loading";
import { loadMenu } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/menu")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ week: search.week }),
  loader: ({ deps }) => loadMenu({ data: deps }),
  pendingComponent: () => <PageLoading header={{ eyebrow: "Menu", title: "Weekly", accent: "menu." }} />,
  component: function Menu() {
    return <MenuPageView data={Route.useLoaderData()} />;
  },
});
