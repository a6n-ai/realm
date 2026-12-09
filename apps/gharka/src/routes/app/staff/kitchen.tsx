import { ConsoleLink, useConsoleRouter } from "@foundry/console/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { TAB_LINK } from "../../../components/link-class";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/kitchen")({ component: KitchenLayout });

const TABS = [
  { to: "/app/staff/kitchen", label: "Weekly menus" },
  { to: "/app/staff/kitchen/catalog", label: "Plans" },
  { to: "/app/staff/kitchen/catalog/ingredients", label: "Ingredients" },
  { to: "/app/staff/kitchen/catalog/delivery", label: "Delivery" },
] as const;

function KitchenLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  // Daily labels draws its own header.
  if (pathname.endsWith("/kitchen/labels")) return <Outlet />;
  // A dish page sits under Weekly menus.
  const tab = TABS.find((t) => t.to === pathname) ?? (pathname.includes("/kitchen/dishes/") ? TABS[0] : undefined);
  return (
    <>
      <PageHeader title="Kitchen" crumbs={[{ label: "Kitchen" }, ...(tab ? [{ label: tab.label }] : [])]} />
      <nav aria-label="Kitchen" className="flex gap-1 overflow-x-auto px-4 pb-4">
        {TABS.map((t) => (
          <ConsoleLink key={t.to} to={t.to} aria-current={tab?.to === t.to ? "page" : undefined} data-active={tab?.to === t.to} className={TAB_LINK}>
            {t.label}
          </ConsoleLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
