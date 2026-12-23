import type { Bound } from "@/lib/runtime/bound";
import { ArrowLeftRightIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import type { swapRulesPageData } from "@/lib/catalog/catalog-rules.page-data.d1";
import { SwapPairGrid } from "./swap-rule-grid";

export function SwapRulesView(grid: Awaited<ReturnType<Bound<typeof swapRulesPageData>>>) {
  return (
    <PageShell>
      <PageHeader
        icon={ArrowLeftRightIcon}
        title="Swap Rules"
        subtitle="Which categories customers may exchange, per plan. Whether a swap actually runs on a given order also depends on that plan having a dish in the target category. Exchange is 1 TU for 1 TU unless a rule sets an exchange override."
      />
      <SwapPairGrid
        {...grid}
      />
    </PageShell>
  );
}
