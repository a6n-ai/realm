import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@foundry/navigation/page-loading";
import { CouponsView } from "@/app/(dashboard)/dashboard/discounts/coupons/coupons-view";
import { loadCoupons } from "../../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/coupons/")({
  loader: () => loadCoupons(),
  pendingComponent: () => <PageLoading layout="list" columns={6} />,
  component: function CouponsPage() {
    return <CouponsView {...Route.useLoaderData()} />;
  },
});
