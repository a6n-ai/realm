import { createFileRoute } from "@tanstack/react-router";
import { BillsList } from "@/components/customer/wallet/bills-list";
import { FinanceStats } from "@/components/customer/wallet/finance-stats";
import { FinancesTabs } from "@/components/customer/wallet/finances-tabs";
import { TransactionsList } from "@/components/customer/wallet/transactions-list";
import { CoinsPanelView, CouponsPanelView, WalletPageView } from "@/components/customer/wallet/wallet-page-view";
import { PageLoading } from "@/components/customer/page-loading";
import { loadWallet } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/wallet")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => search,
  preload: false,
  loader: ({ deps }) => loadWallet({ data: deps }),
  pendingComponent: () => <PageLoading header={{ eyebrow: "Account", title: "Your", accent: "finances.", subtitle: "Coins, bills, and money transactions in one place." }} />,
  component: function Wallet() {
    const data = Route.useLoaderData();
    return (
      <WalletPageView
        stats={<FinanceStats {...data.stats} />}
        tabs={<FinancesTabs active={data.tab} />}
        panel={
          data.tab === "coupons" ? <CouponsPanelView data={data.coupons} />
          : data.tab === "bills" ? <BillsList {...data.bills} />
          : data.tab === "transactions" ? <TransactionsList {...data.transactions} />
          : <CoinsPanelView data={data} />
        }
      />
    );
  },
});
