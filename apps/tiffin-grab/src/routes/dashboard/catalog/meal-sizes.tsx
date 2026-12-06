import { createFileRoute } from "@tanstack/react-router";
import { CatalogList } from "@/app/(dashboard)/dashboard/catalog/catalog-list";
import Loading from "@/app/(dashboard)/dashboard/catalog/meal-sizes/loading";
import { MealSizesView } from "@/app/(dashboard)/dashboard/catalog/meal-sizes/meal-sizes-view";
import { TrialSettingsForms } from "@/app/(dashboard)/dashboard/catalog/meal-sizes/trial-settings-form";
import { loadMealSizes } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/meal-sizes")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadMealSizes({ data: deps.query }),
  pendingComponent: Loading,
  component: function MealSizesPage() {
    const { sizes, trial } = Route.useLoaderData();
    return <MealSizesView sizes={<CatalogList {...sizes} />} trial={<TrialSettingsForms {...trial} />} />;
  },
});
