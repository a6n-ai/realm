import { createFileRoute } from "@tanstack/react-router";
import { CreditCardIcon } from "lucide-react";
import { PayView } from "@/app/(customer)/me/pay/pay-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMePay } from "../../../lib/customer.fns";

export const Route = createFileRoute("/me/pay/$id")({
  validateSearch: (s: Record<string, unknown>) => ({ codeError: typeof s.codeError === "string" ? s.codeError : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) => loadMePay({ data: { id: params.id, codeError: deps.codeError } }),
  pendingComponent: () => <PageSkeleton icon={CreditCardIcon} title="Pay for your booking" layout="detail" />,
  component: function MePay() {
    return <PayView {...Route.useLoaderData()} />;
  },
});
