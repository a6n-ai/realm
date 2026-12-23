import { createFileRoute } from "@tanstack/react-router";
import { SkeletonTable } from "@foundry/design-system";
import { EMPTY_COUPON } from "@/app/(dashboard)/dashboard/discounts/coupons/coupon-form";
import { CouponFormView } from "@/app/(dashboard)/dashboard/discounts/coupons/coupon-form-view";
import { loadNewCoupon } from "../../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/coupons/new")({
  loader: () => loadNewCoupon(),
  pendingComponent: () => <SkeletonTable columns={4} />,
  component: function NewCouponPage() {
    return <CouponFormView {...Route.useLoaderData()} title="New coupon" initial={EMPTY_COUPON} />;
  },
});
