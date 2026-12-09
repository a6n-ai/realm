import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTable } from "@foundry/design-system";
import { CouponFormView } from "@/app/(dashboard)/dashboard/discounts/coupons/coupon-form-view";
import { loadEditCoupon } from "../../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/coupons/$id")({
  loader: ({ params }) => loadEditCoupon({ data: params.id }),
  pendingComponent: () => <SkeletonTable columns={4} />,
  component: function EditCouponPage() {
    return <CouponFormView {...Route.useLoaderData()} />;
  },
});
