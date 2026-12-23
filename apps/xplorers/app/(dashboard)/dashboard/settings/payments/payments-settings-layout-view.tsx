import type { ReactNode } from "react";
import { BanknoteIcon } from "lucide-react";
import { PageHeader } from "@foundry/design-system";
import { PaymentTabs } from "./payment-tabs";

export function PaymentsSettingsLayoutView({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div className="grid gap-6">
      <PageHeader
        icon={BanknoteIcon}
        title="Payment"
        subtitle={
          active
            ? "Cash on delivery is on by default. e-Transfer is optional. Card payments come later via Stripe."
            : "Activate Payments under Integrations to collect booking fees. Method tabs stay available either way."
        }
      />
      <PaymentTabs />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
