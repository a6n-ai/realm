import { ConsoleLink, useConsoleRouter } from "@foundry/ui/admin/router";
import { tabClassName } from "@foundry/ui/admin/search-tabs";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../../../components/shell/page-header";
import { canManageMembers } from "../../../../lib/auth/permissions";

const ORG = "/app/staff/organization";

export const Route = createFileRoute("/app/staff/organization")({ component: OrganizationLayout });

// Not console's OrganizationFrame: it needs console's AppShell, and its header has no Create New.
function OrganizationLayout() {
  const { shell } = Route.useRouteContext();
  const pathname = useConsoleRouter().usePathname();
  const tabs = [
    { to: ORG, label: "Details" },
    { to: `${ORG}/members`, label: "Members", hidden: !canManageMembers(shell.permissions) },
    { to: `${ORG}/roles`, label: "Roles", hidden: !shell.permissions.includes("ac:read") },
    { to: `${ORG}/teams`, label: "Teams", hidden: !shell.permissions.includes("team:update") },
  ];
  // The index tab comes first and its path prefixes the others, so the last match wins.
  const current = tabs.filter((t) => pathname === t.to || pathname.startsWith(`${t.to}/`)).at(-1);
  return (
    <>
      <PageHeader crumbs={[{ label: "Organization", to: ORG }, ...(current ? [{ label: current.label }] : [])]} />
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
