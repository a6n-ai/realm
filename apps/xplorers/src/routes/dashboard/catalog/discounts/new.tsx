import { createFileRoute } from "@tanstack/react-router";
import { TicketPercentIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { EMPTY_DISCOUNT } from "@/app/(dashboard)/dashboard/catalog/discounts/discount-form";
import { DiscountFormView } from "@/app/(dashboard)/dashboard/catalog/discounts/discount-form-view";
import { loadNewDiscount } from "../../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/discounts/new")({
  loader: () => loadNewDiscount(),
  pendingComponent: () => <LoadingView icon={TicketPercentIcon} title="New discount" layout="form" />,
  component: function NewDiscountPage() {
    return (
      <DiscountFormView
        {...Route.useLoaderData()}
        title="New discount"
        subtitle="Applies automatically when a family books a matching class."
        initial={EMPTY_DISCOUNT}
      />
    );
  },
});
