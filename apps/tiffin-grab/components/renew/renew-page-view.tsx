import { ModeSync } from "@/app/(customer)/me/renew/mode-sync";
import { RenewCheckout } from "@/app/(customer)/me/renew/quick-renew-client";
import { CheckoutUnavailable } from "@/components/checkout/checkout-unavailable";
import { HealthForm } from "@/components/health-form/health-form";
import { PageShell } from "@/components/ds";
import { UnpaidRenewalNotice } from "@/components/renew/unpaid-renewal-notice";
import { Wizard } from "@/components/wizard/wizard";
import type { renewPageData } from "@/lib/renewals/renew.page-data";

export function RenewPageView({ data }: { data: Awaited<ReturnType<typeof renewPageData>> }) {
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
        {/* No page header: the wizard's own top bar and step questions say where you are, same as the quick renew screen. */}
        <Wizard {...data.wizard} />
      </div>
    </PageShell>
  );
}
