import { ConsoleRouterProvider } from "@foundry/ui/admin/router";
import { Link, Outlet } from "@tanstack/react-router";
import type { Shell } from "../lib/auth/shell";
import type { BusinessRules } from "../lib/rules";
import { AppMark } from "./auth/auth-kit";
import { EstimateFab } from "./estimate/estimate-fab";
import { NAV } from "./nav";
import { tanstackConsoleRouter } from "./router-adapter";
import { AppShell } from "./shell/app-shell";
import { CreateProvider } from "./shell/create-dialogs";
import { DubaiClock } from "./shell/dubai-clock";
import { FindPalette } from "./shell/find-palette";
import { UserMenu } from "./shell/user-menu";

export default function ConsoleLayout({ shell, rules }: { shell: Shell; rules: BusinessRules }) {
  const brand = (
    <Link to="/app/staff" aria-label={`${shell.organization?.name} home`} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
      <AppMark className="size-8" />
      <span className="truncate text-lg font-semibold">{shell.organization?.name}</span>
    </Link>
  );
  return (
    <ConsoleRouterProvider router={tanstackConsoleRouter}>
      <CreateProvider>
        <AppShell nav={NAV} brand={brand} find={<FindPalette permissions={shell.permissions} />} clock={<DubaiClock rules={rules} />} userMenu={<UserMenu name={shell.user.name} email={shell.user.email} role={shell.role} />}>
          <Outlet />
          {shell.permissions.includes("order:create") ? <EstimateFab /> : null}
        </AppShell>
      </CreateProvider>
    </ConsoleRouterProvider>
  );
}
