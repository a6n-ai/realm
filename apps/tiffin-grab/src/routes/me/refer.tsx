import { createFileRoute } from "@tanstack/react-router";
import { PageLoading } from "@/components/customer/page-loading";
import { ReferPageView } from "@/components/customer/refer/refer-page-view";
import { ReferView } from "@/components/customer/refer/refer-view";
import { loadReferPage } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/refer")({
  preload: false,
  loader: () => loadReferPage(),
  pendingComponent: () => <PageLoading header={{ eyebrow: "Refer", title: "Share TiffinGrab,", accent: "earn coins.", subtitle: "Friends who sign up with your code get coins too." }} />,
  component: function Refer() {
    return (
      <ReferPageView>
        <ReferView {...Route.useLoaderData()} />
      </ReferPageView>
    );
  },
});
