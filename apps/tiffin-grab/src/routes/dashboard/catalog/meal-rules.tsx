import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/catalog/meal-rules/loading";
import { MealRulesView } from "@/app/(dashboard)/dashboard/catalog/meal-rules/meal-rules-view";
import { loadMealRules } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/meal-rules")({
  loader: () => loadMealRules(),
  pendingComponent: Loading,
  component: function MealRulesPage() {
    return <MealRulesView {...Route.useLoaderData()} />;
  },
});
