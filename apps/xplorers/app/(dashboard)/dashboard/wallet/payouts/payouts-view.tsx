import { EventPayoutGrid } from "@foundry/crm";
import type { walletPayoutsPageData } from "@/lib/wallet/wallet.page-data";
import { savePayoutAction } from "../actions";

export function PayoutsView({ rows }: Awaited<ReturnType<typeof walletPayoutsPageData>>) {
  return <EventPayoutGrid rows={rows} onSave={savePayoutAction} />;
}
