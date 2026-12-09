import { Suspense } from "react";
import { Await, createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/customers/(index)/loading";
import { CustomersChrome } from "@/app/(dashboard)/dashboard/customers/customers-chrome";
import { CustomersExportButton } from "@/app/(dashboard)/dashboard/customers/customers-export-button";
import { CustomersTable, CustomerStatCards, InvitePending, NewCustomerButton } from "@/app/(dashboard)/dashboard/customers/customers-view";
import { MarkSectionRead } from "@/components/dashboard/mark-section-read";
import { loadCustomersList } from "../../../lib/customers.fns";

export const Route = createFileRoute("/dashboard/customers/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadCustomersList({ data: deps.query }),
  pendingComponent: Loading,
  component: function CustomersPage() {
    const { frame, stats, list, newCustomer, invites } = Route.useLoaderData();
    return (
      <CustomersChrome
        lead={<MarkSectionRead section="customers" />}
        actions={<NewCustomerButton data={newCustomer} />}
        dateBy={frame.dateBy}
        stats={<CustomerStatCards stats={stats} />}
        tab={frame.tab}
        showPayments={frame.canFinance}
        searchParams={Route.useSearch()}
        listAction={
          <div className="flex flex-wrap items-center gap-2">
            <CustomersExportButton canFinance={frame.canFinance} />
            {frame.tab !== "payments" && invites && (
              <Suspense fallback={null}>
                <Await promise={invites}>{(count) => <InvitePending count={count} />}</Await>
              </Suspense>
            )}
          </div>
        }
        list={<CustomersTable tab={frame.tab} canFinance={frame.canFinance} list={list} />}
      />
    );
  },
});
