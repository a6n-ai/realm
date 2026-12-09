import { useConsoleRouter } from "@foundry/console/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/kitchen")({ component: KitchenLayout });

const CATALOG = "/app/staff/kitchen/catalog";
const CATALOG_PAGES: Record<string, string> = { plans: "Plans", ingredients: "Ingredients", delivery: "Delivery settings" };

function KitchenLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  // Daily labels draws its own header.
  if (pathname.endsWith("/kitchen/labels")) return <Outlet />;
  const page = CATALOG_PAGES[pathname.split("/kitchen/catalog/")[1] ?? ""];
  const crumbs = page
    ? [{ label: "Catalog", to: CATALOG }, { label: page }]
    : pathname.endsWith("/kitchen/catalog")
      ? [{ label: "Catalog" }]
      : // A dish page sits under Weekly menus.
        [{ label: "Kitchen" }, { label: "Weekly menus" }];
  return (
    <>
      <PageHeader crumbs={crumbs} />
      <Outlet />
    </>
  );
}
