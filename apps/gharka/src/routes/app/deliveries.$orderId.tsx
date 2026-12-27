import { createFileRoute, redirect } from "@tanstack/react-router";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { PlanScreen } from "../../components/subscribe/plan-screen";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myDeliveriesFn } from "../../lib/subscribe/me.fns";
import { HomePending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/deliveries/$orderId")({
  loader: async ({ params }) => {
    const [me, detail, urls] = await Promise.all([meFn(), myDeliveriesFn({ data: { orderId: params.orderId } }), getSiteUrls()]);
    // Signed out, or an account we could not link: the home page explains either.
    if (me.state !== "ok") throw redirect({ to: "/app/home" });
    return { me, detail, ...urls };
  },
  staleTime: 30_000,
  head: () => ({ meta: [{ title: "My deliveries - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: HomePending,
  component: DeliveriesPage,
});

function DeliveriesPage() {
  const { me, detail, publicUrl } = Route.useLoaderData();
  const plan = me.plans.find((p) => p.id === detail?.id);
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="deliveries">
      <main data-page="app-deliveries" className={`${PAGE} pt-2 pb-16`}>
        {plan && detail ? (
          <PlanScreen card={me.card} profile={me.profile} email={me.email} plans={me.plans} plan={plan} detail={detail} publicUrl={publicUrl} />
        ) : (
          <p className={`${CARD} p-6 type-body text-muted-foreground`}>We could not find this plan. Sign in with the email you ordered with.</p>
        )}
      </main>
    </CustomerShell>
  );
}
