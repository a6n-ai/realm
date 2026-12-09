import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import customerCss from "@/app/customer.css?url";
import { CustomerLayoutView } from "@/components/customer/customer-layout-view";
import { onWelcome } from "@/lib/customer/on-welcome";
import { checkCustomerGate, loadCustomerShell } from "../../lib/customer-shell.fns";

const display = Bricolage_Grotesque({ subsets: ["latin"], weight: "variable", axes: ["opsz"], variable: "--font-xl-display" });
const body = DM_Sans({ subsets: ["latin"], weight: "variable", axes: ["opsz"], variable: "--font-xl-body" });

export const Route = createFileRoute("/me")({
  // A hover skips the gate: the visit runs it, and each page's server functions refuse on their own.
  beforeLoad: async ({ location, preload }) => {
    if (!preload) await checkCustomerGate({ data: { pathname: location.pathname, search: location.searchStr } });
  },
  loader: () => loadCustomerShell(),
  head: () => ({ links: [{ rel: "stylesheet", href: customerCss }] }),
  component: function Customer() {
    const shell = Route.useLoaderData();
    const { pathname } = useLocation();
    return (
      <div className={`crm-app customer-app ${display.variable} ${body.variable}`}>
        <TimezoneProvider tz={shell.timezone}>
          <CustomerLayoutView shell={shell} welcome={onWelcome(pathname)}>
            <Outlet />
          </CustomerLayoutView>
        </TimezoneProvider>
      </div>
    );
  },
});
