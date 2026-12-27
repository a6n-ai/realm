import { PageLoading } from "@foundry/navigation/page-loading";
import { DeniedState } from "@foundry/ui/admin/error-state";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { createFileRoute } from "@tanstack/react-router";
import { IntegrationError } from "../../../../../components/payments/integration-error";
import { SettingSwitch } from "../../../../../components/payments/setting-switch";
import { setCodFn, stripeSettingsFn } from "../../../../../lib/payments/payments.fns";

export const Route = createFileRoute("/app/staff/settings/integrations/cash")({
  loader: () => stripeSettingsFn(),
  pendingComponent: () => <PageLoading layout="form" rows={1} />,
  errorComponent: IntegrationError,
  component: CashPage,
});

function CashPage() {
  const s = Route.useLoaderData();
  if (!s) return <DeniedState />;
  return (
    <SettingsCard title="Checkout" description="How customers pay on the website.">
      <SettingSwitch
        title="Accept cash on delivery"
        description="Customers can order on the website and pay in cash. Each order waits under Orders → To approve."
        checked={s.cod}
        save={(enabled) => setCodFn({ data: { enabled } })}
        saved={(on) => (on ? "Cash on delivery is on" : "Cash on delivery is off")}
      />
    </SettingsCard>
  );
}
