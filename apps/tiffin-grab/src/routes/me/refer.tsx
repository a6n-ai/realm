import { createFileRoute } from "@tanstack/react-router";
import { OrbLoading } from "@/components/customer/orb-loading";
import { ReferPageView } from "@/components/customer/refer/refer-page-view";
import { ReferView } from "@/components/customer/refer/refer-view";
import { loadReferPage } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/refer")({
  preload: false,
  loader: () => loadReferPage(),
  pendingComponent: OrbLoading,
  component: function Refer() {
    return (
      <ReferPageView>
        <ReferView {...Route.useLoaderData()} />
      </ReferPageView>
    );
  },
});
