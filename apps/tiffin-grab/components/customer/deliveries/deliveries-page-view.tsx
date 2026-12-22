import { DeliveriesView } from "@/components/customer/deliveries/deliveries-view";
import { NoPlan } from "@/components/customer/deliveries/no-plan";
import type { loadCustomerDeliveriesD1 as loadCustomerDeliveries } from "@/lib/deliveries/view/customer-plan.service.d1";

export function DeliveriesPageView({ data }: { data: Awaited<ReturnType<typeof loadCustomerDeliveries>> }) {
  if (data.kind === "none") return <NoPlan waitlisted={data.waitlisted} ended={data.ended} cardAvailable={data.cardAvailable} />;
  return (
    <div className="mx-auto w-full max-w-[1280px]">
      <DeliveriesView {...data} />
    </div>
  );
}
