import { createFileRoute } from "@tanstack/react-router";
import { RepAllowanceForm } from "@/app/(dashboard)/dashboard/discounts/rep-allowance/form";
import Loading from "@/app/(dashboard)/dashboard/discounts/rep-allowance/loading";
import { REP_SPEC } from "../../../components/discount-specs";
import { loadRepAllowance } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/rep-allowance")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadRepAllowance({ data: deps.query }),
  pendingComponent: Loading,
  component: function RepAllowance() {
    return <RepAllowanceForm {...Route.useLoaderData()} repSpec={REP_SPEC} />;
  },
});
