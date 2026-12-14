import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { DeliveryDays } from "../../components/subscribe/deliveries";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { getSiteUrls } from "../../lib/site.fns";
import { changeMyDayFn, meFn, myDeliveriesFn } from "../../lib/subscribe/me.fns";

export const Route = createFileRoute("/app/deliveries/$orderId")({
  loader: async ({ params }) => {
    const [me, plan, urls] = await Promise.all([meFn(), myDeliveriesFn({ data: { orderId: params.orderId } }), getSiteUrls()]);
    return { me, plan, ...urls };
  },
  head: () => ({ meta: [{ title: "My deliveries - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: DeliveriesPage,
});

const WHY: Record<string, string> = {
  too_late: "That day is past its cut-off, so it can no longer change.",
  not_found: "That day can not be changed.",
  overlap: "Another plan already has a delivery on that day.",
  signed_out: "Sign in again to change a delivery.",
  pause_limit: "That would go past the pause limit for your plan. Contact us if you need more.",
};

function DeliveriesPage() {
  const { me, plan, publicUrl } = Route.useLoaderData();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(date: string, action: "pause" | "resume") {
    if (!plan) return;
    setError(null);
    setBusy(date);
    try {
      const res = await changeMyDayFn({ data: { orderId: plan.id, date, action } });
      if (!res.ok) setError(WHY[res.code] ?? "Could not save. Try again.");
      await router.invalidate();
    } catch {
      setError("Could not save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="deliveries">
      <main data-page="app-deliveries" className={`${PAGE} pt-2 pb-16`}>
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2">
            <Link to="/app/home" className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 self-start rounded-full px-0")}>
              My plan
            </Link>
            <h1 className="type-h2 font-bold">{plan ? plan.planName : "Deliveries"}</h1>
            {plan ? (
              <p className="type-body-s text-muted-foreground">
                {plan.status === "pending" ? "We have your order. Your delivery days appear here once we approve it." : "Pause a day before its cut-off and it moves to the end of your plan."}{" "}
                <Link to="/app/support" search={{ order: plan.id }} className="underline underline-offset-4">
                  Need help with this plan?
                </Link>
              </p>
            ) : null}
          </div>
          {plan?.status === "pending" ? null : plan ? (
            <div className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
              {error ? (
                <p role="alert" className="type-body-s text-destructive">
                  {error}
                </p>
              ) : null}
              <DeliveryDays days={plan.deliveries} busy={busy} onChange={change} />
            </div>
          ) : (
            <div className={cn(CARD, "flex flex-col items-start gap-4 p-6 sm:p-10")}>
              <p className="type-body text-muted-foreground">We could not find this plan. Sign in with the email you ordered with.</p>
            </div>
          )}
        </div>
      </main>
    </CustomerShell>
  );
}
