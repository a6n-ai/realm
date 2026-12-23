import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTable } from "@foundry/design-system";
import { CouponsView } from "@/app/(dashboard)/dashboard/discounts/coupons/coupons-view";
import { loadCoupons } from "../../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/coupons/")({
  loader: () => loadCoupons(),
  pendingComponent: () => <SkeletonTable columns={6} />,
  component: function CouponsPage() {
    return <CouponsView {...Route.useLoaderData()} />;
  },
});
