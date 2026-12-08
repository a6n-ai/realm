import { createFileRoute } from "@tanstack/react-router";
import { DiscountStats } from "@/app/(dashboard)/dashboard/discounts/discount-stats";
import { KindsForm } from "@/app/(dashboard)/dashboard/discounts/kinds/form";
import Loading from "@/app/(dashboard)/dashboard/discounts/kinds/loading";
import { KINDS_SPEC } from "../../../components/discount-specs";
import { loadDiscountKinds } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/kinds")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadDiscountKinds({ data: deps.query }),
  pendingComponent: Loading,
  component: function DiscountKinds() {
    const { stats, ...form } = Route.useLoaderData();
    return (
      <div className="grid grid-cols-1 gap-6">
        <DiscountStats items={stats} />
        <KindsForm {...form} spec={KINDS_SPEC} />
      </div>
    );
  },
});
