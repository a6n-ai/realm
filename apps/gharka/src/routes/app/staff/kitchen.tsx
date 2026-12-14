import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, Outlet, useSearch } from "@tanstack/react-router";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/kitchen")({ component: KitchenLayout });

const KITCHEN = "/app/staff/kitchen";
const CATALOG = "/app/staff/kitchen/catalog";
const CATALOG_PAGES: Record<string, string> = { plans: "Plans", dishes: "Dishes & Categories", "meal-sizes": "Meal sizes", "meal-times": "Meal times", ingredients: "Ingredients", "portion-sizes": "Portion sizes", "order-periods": "Order periods" };
// These two came from Settings and rely on its layout's padding.
const PADDED = [`${CATALOG}/portion-sizes`, `${CATALOG}/order-periods`];

function KitchenLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  const { from } = useSearch({ strict: false });
  // Daily labels and Discounts draw their own header.
  if (pathname.endsWith("/kitchen/labels") || pathname === `${CATALOG}/discounts`) return <Outlet />;
  const page = CATALOG_PAGES[from === "dishes" ? "dishes" : (pathname.split("/kitchen/catalog/")[1] ?? "")];
  const crumbs = page
    ? // A dish page opened from the list links back to it.
      [{ label: "Catalog", to: CATALOG }, { label: page, to: from === "dishes" ? `${CATALOG}/dishes` : undefined }]
    : pathname.endsWith("/kitchen/catalog")
      ? [{ label: "Catalog" }]
      : // A dish page opened from the week screen sits under Weekly menus.
        [{ label: "Kitchen", to: KITCHEN }, { label: "Weekly menus", to: KITCHEN }];
  return (
    <>
      <PageHeader crumbs={crumbs} />
      {PADDED.includes(pathname) ? <div className="grid min-w-0 content-start gap-6 px-4 pb-8"><Outlet /></div> : <Outlet />}
    </>
  );
}
