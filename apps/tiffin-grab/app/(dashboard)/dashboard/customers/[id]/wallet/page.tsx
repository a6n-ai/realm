import { Suspense } from "react";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { requirePagePermission } from "@/lib/auth/guards";
import { customerWalletCards, customerWalletRows } from "@/lib/customers/customer-tabs.page-data";
import { loadCustomer } from "../data";
import { CustomerWalletCardsView, CustomerWalletLedger, CustomerWalletTableView } from "../tab-views";
import { CustomerWalletTableSkeleton } from "./customer-wallet-table";

type SearchParams = Promise<Record<string, string | undefined>>;

/** Wallet tab: this customer's coin balance and every ledger row behind it. */
export default function CustomerWalletPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<StatCardsSkeleton count={5} />}>
        <WalletStats params={params} />
      </Suspense>
      <CustomerWalletLedger>
        <Suspense fallback={<CustomerWalletTableSkeleton />}>
          <WalletRows params={params} searchParams={searchParams} />
        </Suspense>
      </CustomerWalletLedger>
    </div>
  );
}

// Wallet data (memos, who gave coins) is admin-only, same as the Wallet section.
async function WalletStats({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ wallet: ["read"] });
  const { profile } = await loadCustomer((await params).id);
  const cards = await customerWalletCards(profile);
  return cards && <CustomerWalletCardsView cards={cards} />;
}

async function WalletRows({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requirePagePermission({ wallet: ["read"] });
  const [{ profile }, search] = await Promise.all([params.then(({ id }) => loadCustomer(id)), searchParams]);
  const data = await customerWalletRows(profile, search);
  return data && <CustomerWalletTableView data={data} />;
}
