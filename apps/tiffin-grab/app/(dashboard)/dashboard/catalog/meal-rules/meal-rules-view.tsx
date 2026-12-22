import type { Bound } from "@/lib/runtime/bound";
import { ListChecksIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import type { mealRulesPageData } from "@/lib/catalog/catalog-rules.page-data.d1";
import { RulesList } from "./rules-list";

export function MealRulesView(lists: Awaited<ReturnType<Bound<typeof mealRulesPageData>>>) {
  return (
    <PageShell>
      <PageHeader
        icon={ListChecksIcon}
        title="Meal Rules"
        subtitle="Additional limits that apply to the final meal, beyond meal size composition and swap limits."
      />
      <RulesList {...lists} />
    </PageShell>
  );
}
