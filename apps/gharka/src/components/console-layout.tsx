import { ConsoleRouterProvider } from "@foundry/console/router";
import { Outlet } from "@tanstack/react-router";
import type { Shell } from "../lib/auth/shell";
import type { BusinessRules } from "../lib/rules";
import { NAV } from "./nav";
import { tanstackConsoleRouter } from "./router-adapter";
import { AppShell } from "./shell/app-shell";
import { CreateProvider } from "./shell/create-dialogs";
import { DubaiClock } from "./shell/dubai-clock";
import { FindPalette } from "./shell/find-palette";
import { UserMenu } from "./shell/user-menu";

export default function ConsoleLayout({ shell, rules }: { shell: Shell; rules: BusinessRules }) {
  const brand = <span className="truncate px-2 py-1.5 text-sm font-medium group-data-[collapsible=icon]:hidden">{shell.organization?.name}</span>;
  return (
    <ConsoleRouterProvider router={tanstackConsoleRouter}>
      <CreateProvider>
        <AppShell nav={NAV} brand={brand} find={<FindPalette permissions={shell.permissions} />} clock={<DubaiClock rules={rules} />} userMenu={<UserMenu name={shell.user.name} email={shell.user.email} />}>
          <Outlet />
        </AppShell>
      </CreateProvider>
    </ConsoleRouterProvider>
  );
}
