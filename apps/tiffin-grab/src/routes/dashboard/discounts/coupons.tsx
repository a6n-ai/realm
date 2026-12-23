import { createFileRoute } from "@tanstack/react-router";
import { CouponsManager } from "@/app/(dashboard)/dashboard/discounts/coupons/coupons-manager";
import Loading from "@/app/(dashboard)/dashboard/discounts/coupons/loading";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { COUPONS_SPEC } from "../../../components/discount-specs";
import { loadCoupons } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/coupons")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadCoupons({ data: deps.query }),
  pendingComponent: Loading,
  component: function Coupons() {
    const { groupMissing, ...manager } = Route.useLoaderData();
    return (
      <>
        {groupMissing && (
          <Alert variant="destructive" className="mb-6">
            <AlertDescription>That customer group was not found. The new coupon is not restricted to a group.</AlertDescription>
          </Alert>
        )}
        <CouponsManager {...manager} spec={COUPONS_SPEC} />
      </>
    );
  },
});
