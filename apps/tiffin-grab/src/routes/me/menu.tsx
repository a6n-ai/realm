import { createFileRoute } from "@tanstack/react-router";
import { MenuPageView } from "@/components/customer/meals/menu-page-view";
import { OrbLoading } from "@/components/customer/orb-loading";
import { loadMenu } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/menu")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ week: search.week }),
  loader: ({ deps }) => loadMenu({ data: deps }),
  pendingComponent: OrbLoading,
  component: function Menu() {
    return <MenuPageView data={Route.useLoaderData()} />;
  },
});
