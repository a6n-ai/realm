import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/kitchen")({ component: KitchenLayout });

const KITCHEN = "/app/staff/kitchen";
const CATALOG = "/app/staff/kitchen/catalog";
const CATALOG_PAGES: Record<string, string> = { plans: "Plans", dishes: "Dishes & Categories", "meal-sizes": "Meal sizes", "meal-times": "Meal times", ingredients: "Ingredients", "portion-sizes": "Portion sizes", "order-periods": "Order periods" };

function KitchenLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  // Daily labels, Discounts, Coupons and each dish page draw their own header.
  if (pathname.endsWith("/kitchen/labels") || pathname === `${CATALOG}/discounts` || pathname === `${CATALOG}/coupons` || pathname.includes("/kitchen/dishes/")) return <Outlet />;
  const page = CATALOG_PAGES[pathname.split("/kitchen/catalog/")[1] ?? ""];
  const crumbs = page
    ? [{ label: "Catalog", to: CATALOG }, { label: page }]
    : pathname.endsWith("/kitchen/catalog")
      ? [{ label: "Catalog" }]
      : [{ label: "Kitchen", to: KITCHEN }, { label: "Weekly menus", to: KITCHEN }];
  return (
    <>
      <PageHeader crumbs={crumbs} />
      <Outlet />
    </>
  );
}
