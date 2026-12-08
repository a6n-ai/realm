import { requirePagePermission } from "@/lib/auth/guards";
import { getProvinceTaxes } from "@/lib/tax/province-taxes";
import { ProvinceTaxForm } from "./province-tax-form";
import { PaymentsBackLink } from "../back-link";

// Tax only; coin limits are under Wallet -> Settings.
export default async function CheckoutRulesPage() {
  await requirePagePermission({ finance: ["manage"] });
  const provinceTaxes = await getProvinceTaxes();

  return (
    <div className="grid gap-6">
      <PaymentsBackLink />
      <ProvinceTaxForm overrides={provinceTaxes} />
    </div>
  );
}
