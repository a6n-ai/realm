import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/payments/stripe/loading";
import { ReconcileButton } from "@/app/(dashboard)/dashboard/payments/stripe/reconcile-dialog";
import { StripeTable } from "@/app/(dashboard)/dashboard/payments/stripe/stripe-table";
import { SectionCard } from "@/components/ds";
import { PaymentsTop } from "../../../components/payments-top";
import { loadStripePayments } from "../../../lib/payments.fns";

export const Route = createFileRoute("/dashboard/payments/stripe")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadStripePayments({ data: deps.query }),
  pendingComponent: Loading,
  component: function StripePayments() {
    const { cards, ...table } = Route.useLoaderData();
    return (
      <>
        <PaymentsTop cards={cards} />
        <SectionCard title="Stripe payments" action={<ReconcileButton />}>
          <StripeTable {...table} />
        </SectionCard>
      </>
    );
  },
});
