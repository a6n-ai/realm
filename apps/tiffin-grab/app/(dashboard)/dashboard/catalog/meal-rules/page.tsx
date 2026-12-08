import { Suspense } from "react";
import { ListChecksIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { mealRulesPageData } from "@/lib/catalog/catalog-rules.page-data";
import { MealRulesView } from "./meal-rules-view";

export default function MealRulesPage() {
  return (
    <Suspense fallback={<PageShell><PageHeader icon={ListChecksIcon} title="Meal Rules" /></PageShell>}>
      <MealRulesData />
    </Suspense>
  );
}

async function MealRulesData() {
  await requirePagePermission({ catalog: ["read"] });
  return <MealRulesView {...await mealRulesPageData()} />;
}
