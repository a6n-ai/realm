import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/catalog/swaps/loading";
import { SwapRulesView } from "@/app/(dashboard)/dashboard/catalog/swaps/swaps-view";
import { loadSwapRules } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/swaps")({
  loader: () => loadSwapRules(),
  pendingComponent: Loading,
  component: function SwapRulesPage() {
    return <SwapRulesView {...Route.useLoaderData()} />;
  },
});
