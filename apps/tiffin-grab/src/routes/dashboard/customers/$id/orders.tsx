import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/customers/[id]/orders/loading";
import { CustomerOrdersView, CustomerPaymentCardsView, CustomerPaymentsSection, CustomerPaymentsTableView } from "@/app/(dashboard)/dashboard/customers/[id]/tab-views";
import { loadCustomerOrdersTab } from "../../../../lib/customer-record.fns";

export const Route = createFileRoute("/dashboard/customers/$id/orders")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  preload: false,
  loader: ({ params, deps }) => loadCustomerOrdersTab({ data: { id: params.id, search: deps.search } }),
  pendingComponent: Loading,
  component: function Orders() {
    const { orders, cards, table } = Route.useLoaderData();
    const search = Route.useSearch();
    const { id } = Route.useParams();
    return (
      <CustomerOrdersView
        data={orders}
        summary={cards && <CustomerPaymentCardsView cards={cards} />}
        payments={
          table && (
            <CustomerPaymentsSection id={id} search={search}>
              <CustomerPaymentsTableView table={table} />
            </CustomerPaymentsSection>
          )
        }
      />
    );
  },
});
