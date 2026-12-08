import { ConsoleLink, useConsoleRouter } from "@foundry/console/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { TAB_LINK } from "../../../components/link-class";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/kitchen")({ component: KitchenLayout });

const TABS = [
  { to: "/app/staff/kitchen", label: "Menu cycle" },
  { to: "/app/staff/kitchen/ingredients", label: "Ingredients" },
  { to: "/app/staff/kitchen/plans", label: "Plans" },
] as const;

function KitchenLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  // A dish page sits under Menu cycle.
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
