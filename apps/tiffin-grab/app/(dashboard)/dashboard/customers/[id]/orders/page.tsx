import { Suspense } from "react";
import { Skeleton } from "@foundry/ui/skeleton";
import { can, requirePagePermission } from "@/lib/auth/guards";
import type { CustomerProfile } from "@/lib/customers/customer-record.page-data";
import { customerOrdersData, customerPaymentCards, customerPaymentTable } from "@/lib/customers/customer-tabs.page-data";
import { PaymentsTableSkeleton } from "../../../payments/payments-table";
import { loadCustomer } from "../data";
import { CustomerOrdersView, CustomerPaymentCardsView, CustomerPaymentsSection, CustomerPaymentsTableView } from "../tab-views";

type Search = Record<string, string | undefined>;

/** Orders tab: every subscription (each row opens the order page, which owns its calendar and log), then where live plans deliver. */
export default async function CustomerOrdersPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  await requirePagePermission({ order: ["read"] });
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const { profile } = await loadCustomer(id);
  const [data, canFinance] = await Promise.all([customerOrdersData(profile, search), can({ finance: ["read"] })]);
  return (
    <CustomerOrdersView
      data={data}
      summary={
        canFinance && (
          <Suspense fallback={<Skeleton className="h-28 w-full" />}>
            <PaymentCards profile={profile} />
          </Suspense>
        )
      }
      payments={
        canFinance && (
          <CustomerPaymentsSection id={id} search={search}>
            <Suspense fallback={<PaymentsTableSkeleton scope="customer" />}>
              <Payments profile={profile} search={search} />
            </Suspense>
          </CustomerPaymentsSection>
        )
      }
    />
  );
}

async function PaymentCards({ profile }: { profile: CustomerProfile }) {
  const cards = await customerPaymentCards(profile);
  return cards && <CustomerPaymentCardsView cards={cards} />;
}

async function Payments({ profile, search }: { profile: CustomerProfile; search: Search }) {
  const table = await customerPaymentTable(profile, search);
  return table && <CustomerPaymentsTableView table={table} />;
}
