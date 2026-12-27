import { createFileRoute } from "@tanstack/react-router";
import { WalletIcon } from "lucide-react";
import { WalletView } from "@/app/(customer)/me/wallet/wallet-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeWallet } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/wallet")({
  validateSearch: (s: Record<string, unknown>) => ({ tab: typeof s.tab === "string" ? s.tab : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeWallet({ data: deps }),
  pendingComponent: () => <PageSkeleton icon={WalletIcon} title="Finances" subtitle="Coins, payments, and money transactions in one place." layout="list" />,
  component: function MeWallet() {
    return <WalletView {...Route.useLoaderData()} />;
  },
});
