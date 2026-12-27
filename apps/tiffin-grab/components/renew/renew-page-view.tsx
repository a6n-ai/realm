import { ModeSync } from "@/app/(customer)/me/renew/mode-sync";
import { RenewCheckout } from "@/app/(customer)/me/renew/quick-renew-client";
import { CheckoutUnavailable } from "@/components/checkout/checkout-unavailable";
import { HealthForm } from "@/components/health-form/health-form";
import { PageShell } from "@/components/ds";
import { UnpaidRenewalNotice } from "@/components/renew/unpaid-renewal-notice";
import { PlanBuilder } from "@/components/wizard/plan-builder";
import type { renewPageDataD1 } from "@/lib/renewals/renew.page-data.d1";

export function RenewPageView({ data }: { data: Awaited<ReturnType<ReturnType<typeof renewPageDataD1>>> }) {
  if (data.kind === "unpaid") return <PageShell><UnpaidRenewalNotice payPublicId={data.payPublicId} /></PageShell>;
  if (data.kind === "unavailable") return <CheckoutUnavailable />;
  if (data.kind === "quick") {
    return (
      <PageShell>
        <ModeSync mode={data.mode} />
        <div className="mx-auto w-full max-w-5xl">
          <RenewCheckout data={data.quick} checkout={data.checkout} modes={data.modes} />
        </div>
      </PageShell>
    );
  }
  if (data.kind === "health") {
    return (
      <PageShell>
        <ModeSync mode={data.mode} />
        <div className="mx-auto w-full max-w-5xl">
          <HealthForm {...data.form} />
        </div>
      </PageShell>
    );
  }
  return (
    <PageShell>
      <ModeSync mode={data.mode} />
      <div className="mx-auto w-full max-w-3xl">
        <PlanBuilder {...data.wizard} sections={data.sections} />
      </div>
    </PageShell>
  );
}
