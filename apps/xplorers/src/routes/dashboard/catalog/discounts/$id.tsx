import { createFileRoute } from "@tanstack/react-router";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { DiscountFormView } from "@/app/(dashboard)/dashboard/catalog/discounts/discount-form-view";
import { loadEditDiscount } from "../../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/discounts/$id")({
  loader: ({ params }) => loadEditDiscount({ data: params.id }),
  pendingComponent: LoadingView,
  component: function EditDiscountPage() {
    return <DiscountFormView {...Route.useLoaderData()} />;
  },
});
