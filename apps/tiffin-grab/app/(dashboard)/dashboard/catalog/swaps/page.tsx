import { Suspense } from "react";
import { ArrowLeftRightIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { swapRulesPageData } from "@/lib/catalog/catalog-rules.page-data";
import { SwapRulesView } from "./swaps-view";

export default function SwapRulesPage() {
  return (
    <Suspense fallback={<PageShell><PageHeader icon={ArrowLeftRightIcon} title="Swap Rules" /></PageShell>}>
      <SwapRulesData />
    </Suspense>
  );
}

async function SwapRulesData() {
  await requirePagePermission({ catalog: ["read"] });
  return <SwapRulesView {...await swapRulesPageData()} />;
}
