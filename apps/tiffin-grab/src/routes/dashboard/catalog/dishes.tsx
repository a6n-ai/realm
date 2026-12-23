import { createFileRoute } from "@tanstack/react-router";
import { CatalogList } from "@/app/(dashboard)/dashboard/catalog/catalog-list";
import Loading from "@/app/(dashboard)/dashboard/catalog/dishes/loading";
import { DishesView } from "@/app/(dashboard)/dashboard/catalog/dishes/dishes-view";
import { loadDishes } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/dishes")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadDishes({ data: deps.query }),
  pendingComponent: Loading,
  component: function DishesPage() {
    const { dishes, addons, categories } = Route.useLoaderData();
    return <DishesView dishes={<CatalogList {...dishes} />} addons={<CatalogList {...addons} />} categories={<CatalogList {...categories} />} />;
  },
});
