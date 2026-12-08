import { ConsoleLink, useConsoleRouter } from "@foundry/console/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { canManageMembers } from "../../../lib/auth/permissions";
import { TAB_LINK } from "../../../components/link-class";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/settings")({ component: SettingsLayout });

function SettingsLayout() {
  const { shell } = Route.useRouteContext();
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  const tabs = [
    { to: "/app/staff/settings", label: "General" },
    ...(canManageMembers(shell.permissions) ? [{ to: "/app/staff/settings/members", label: "Members" }] : []),
    ...(shell.permissions.includes("ac:read") ? [{ to: "/app/staff/settings/roles", label: "Roles" }] : []),
    ...(shell.permissions.includes("team:update") ? [{ to: "/app/staff/settings/teams", label: "Teams" }] : []),
    ...(shell.permissions.includes("payment:settings") ? [{ to: "/app/staff/settings/integrations", label: "Integrations" }] : []),
    { to: "/app/staff/settings/account", label: "Account" },
  ];
  const tab = tabs.find((t) => t.to === pathname);
  return (
    <>
      <PageHeader title="Settings" crumbs={[{ label: "Settings" }, ...(tab ? [{ label: tab.label }] : [])]} />
      <div className="grid gap-6 px-4 pb-8 md:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Settings" className="flex gap-1 overflow-x-auto md:flex-col">
          {tabs.map((t) => (
            <ConsoleLink
              key={t.to}
              to={t.to}
              aria-current={pathname === t.to ? "page" : undefined}
              data-active={pathname === t.to}
              className={TAB_LINK}
            >
              {t.label}
            </ConsoleLink>
          ))}
        </nav>
        <div className="grid min-w-0 content-start gap-6">
          <Outlet />
        </div>
      </div>
    </>
  );
}
