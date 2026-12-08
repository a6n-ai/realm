import { createFileRoute } from "@tanstack/react-router";
import { PayForm } from "@/app/(customer)/me/pay/[paymentId]/pay-form";
import { OrbLoading } from "@/components/customer/orb-loading";
import { loadPay } from "../../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/pay/$paymentId")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ isReturn: search.return === "1" }),
  preload: false,
  loader: ({ params, deps }) => loadPay({ data: { id: params.paymentId, isReturn: deps.isReturn } }),
  pendingComponent: OrbLoading,
  component: function Pay() {
    const data = Route.useLoaderData();
    return <PayForm key={data.paymentId} {...data} />;
  },
});
