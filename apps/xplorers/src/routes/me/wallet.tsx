import { createFileRoute } from "@tanstack/react-router";
import { WalletView } from "@/app/(customer)/me/wallet/wallet-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeWallet } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/wallet")({
  validateSearch: (s: Record<string, unknown>) => ({ tab: typeof s.tab === "string" ? s.tab : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeWallet({ data: deps }),
  pendingComponent: PageSkeleton,
  component: function MeWallet() {
    return <WalletView {...Route.useLoaderData()} />;
  },
});
