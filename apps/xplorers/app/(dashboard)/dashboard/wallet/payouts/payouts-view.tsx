import { EventPayoutGrid } from "@foundry/crm";
import { shownError } from "@/lib/actions/shown-error";
import type { walletPayoutsPageData } from "@/lib/wallet/wallet.page-data";
import { savePayoutAction } from "../actions";

export function PayoutsView({ rows }: Awaited<ReturnType<typeof walletPayoutsPageData>>) {
  return <EventPayoutGrid rows={rows} onSave={shownError(savePayoutAction)} />;
}
