import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DiscountsLayoutView } from "@/app/(dashboard)/dashboard/discounts/discounts-layout-view";
import { checkDiscountsAccess } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkDiscountsAccess();
  },
  component: function Discounts() {
    return (
      <DiscountsLayoutView>
        <Outlet />
      </DiscountsLayoutView>
    );
  },
});
