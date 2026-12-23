import Link from "next/link";
import { WalletLedgerTable } from "@foundry/crm";
import type { walletLedgerPageData } from "@/lib/wallet/wallet.page-data";

export function WalletLedgerView({ rows, page, size, total }: Awaited<ReturnType<typeof walletLedgerPageData>>) {
  return (
    <div className="grid gap-6">
      <p className="text-muted-foreground text-sm">
        To give or take coins, open the customer under{" "}
        <Link href="/dashboard/customers" className="underline">
          Customers
        </Link>
        .
      </p>
      <WalletLedgerTable rows={rows} page={page} size={size} total={total} orderColumnLabel="Booking" />
    </div>
  );
}
