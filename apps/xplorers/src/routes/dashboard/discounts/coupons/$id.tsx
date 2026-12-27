import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@foundry/navigation/page-loading";
import { CouponFormView } from "@/app/(dashboard)/dashboard/discounts/coupons/coupon-form-view";
import { loadEditCoupon } from "../../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/coupons/$id")({
  loader: ({ params }) => loadEditCoupon({ data: params.id }),
  pendingComponent: () => <PageLoading layout="form" />,
  component: function EditCouponPage() {
    return <CouponFormView {...Route.useLoaderData()} />;
  },
});
