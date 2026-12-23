import { createFileRoute } from "@tanstack/react-router";
import { UtensilsCrossedIcon } from "lucide-react";
import { MealTypesForm } from "@/app/(dashboard)/dashboard/settings/meal-types-form";
import Loading from "@/app/(dashboard)/dashboard/settings/meal-types/loading";
import { PageHeader, SectionCard } from "@/components/ds";
import { loadMealTypes } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/meal-types")({
  loader: () => loadMealTypes(),
  pendingComponent: Loading,
  component: function MealTypes() {
    const mealTypes = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={UtensilsCrossedIcon} title="Meal types" />
        <SectionCard title="Dish Categories" subtitle="Per-plan-type dish categories, accent colour, and menu title prefix.">
          <MealTypesForm initial={mealTypes} />
        </SectionCard>
      </div>
    );
  },
});
