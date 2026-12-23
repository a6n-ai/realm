import { createFileRoute } from "@tanstack/react-router";
import { OrderDetailBody } from "@/app/(dashboard)/dashboard/orders/[id]/detail-view";
import Loading from "@/app/(dashboard)/dashboard/orders/[id]/loading";
import { OrderInquiryCardView } from "@/app/(dashboard)/dashboard/orders/[id]/order-inquiry-card-view";
import { PageShell } from "@/components/ds";
import { loadOrder } from "../../../lib/orders.fns";

export const Route = createFileRoute("/dashboard/orders/$id")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  // Only these two change the data. A tab or an activity filter in the URL must not reload the order.
  loaderDeps: ({ search }) => ({ week: search.week, free: search.free }),
  preload: false,
  loader: ({ params, deps }) => loadOrder({ data: { id: params.id, ...deps } }),
  pendingComponent: Loading,
  component: function Order() {
    const { page, inquiry } = Route.useLoaderData();
    return (
      <PageShell>
        <OrderDetailBody key={page.publicId} data={page} inquiryCard={<OrderInquiryCardView data={inquiry} orderPublicId={page.publicId} timezone={page.timezone} />} />
      </PageShell>
    );
  },
});
