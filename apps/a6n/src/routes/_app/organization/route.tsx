import { ConsoleLink, useConsoleRouter } from "@foundry/ui/admin/router";
import { tabClassName } from "@foundry/ui/admin/search-tabs";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../../components/shell/page-header";
import { canManageMembers } from "../../../lib/auth/permissions";

const ORG = "/organization";

export const Route = createFileRoute("/_app/organization")({ component: OrganizationLayout });

// Not console's OrganizationFrame: it needs console's AppShell, and a6n has its own.
function OrganizationLayout() {
  const { shell } = Route.useRouteContext();
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  const tabs = [
    { to: ORG, label: "Details" },
    { to: `${ORG}/members`, label: "Members", hidden: !canManageMembers(shell.permissions) },
    { to: `${ORG}/roles`, label: "Roles", hidden: !shell.permissions.includes("ac:read") },
    { to: `${ORG}/teams`, label: "Teams", hidden: !shell.permissions.includes("team:update") },
    { to: `${ORG}/org-chart`, label: "Org chart" },
  ];
  const current = tabs.find((t) => t.to === pathname);
  return (
    <>
      {/* No `to` on the first crumb: this header would turn it into a back link over the tabs. */}
      <PageHeader crumbs={[{ label: "Organization" }, ...(current ? [{ label: current.label }] : [])]} />
      <nav aria-label="Organization" className="flex gap-1 overflow-x-auto px-3 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs
          .filter((t) => !t.hidden)
          .map((t) => (
            <ConsoleLink key={t.to} to={t.to} aria-current={t === current ? "page" : undefined} data-active={t === current} className={tabClassName}>
              {t.label}
            </ConsoleLink>
          ))}
      </nav>
      <Outlet />
    </>
  );
}
