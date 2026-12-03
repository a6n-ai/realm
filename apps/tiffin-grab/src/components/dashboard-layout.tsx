import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { CrmShell } from "@foundry/crm";
import { RouteIcon, TruckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { geistSansAdmin } from "@/app/(dashboard)/dashboard/admin-font";
import { AppBrand } from "@/components/app-brand";
import { AppCurrencyProvider } from "@/components/app-currency";
import {
  DashboardActions,
  DashboardBell,
  DashboardBottomNav,
  DashboardBreadcrumbs,
  DashboardClock,
  DashboardFooter,
  DashboardLive,
  DashboardOrgSwitcher,
  DashboardProviders,
  DashboardSearch,
  DashboardSidebar,
} from "@/components/dashboard/dashboard-frame";
import { MobileOnly } from "@/components/dashboard/mobile-only";
import { NavAccessProvider } from "@/components/dashboard/nav-access-provider";
import { RouteStatusLine } from "@/components/dashboard/route-status-line";
import type { loadDashboardContext } from "../lib/dashboard-layout.fns";

type Context = Awaited<ReturnType<typeof loadDashboardContext>>;

// The Next layout's RouteStatus is an async server component; here the loader brings the two lines.
function RouteLines({ today, next }: Context["route"]) {
  if (!today && !next) return null;
  return (
    <div className="border-border grid min-w-0 gap-1.5 border-t pt-2">
      <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">OptimoRoute</span>
      {today ? <RouteStatusLine line={today} icon={TruckIcon} label="Today" /> : null}
      {next ? <RouteStatusLine line={next} icon={RouteIcon} label="Next day" /> : null}
    </div>
  );
}

/** The markup of app/(dashboard)/dashboard/layout.tsx around the page, fed by loadDashboardContext. */
export function DashboardLayout({ context: c, children }: { context: Context; children: ReactNode }) {
  const orgSwitcher = c.organizations.length > 1 ? <DashboardOrgSwitcher organizations={c.organizations} activeOrganizationId={c.activeOrganizationId} /> : null;
  const bell = <DashboardBell userPublicId={c.userId} initial={c.feed} bootstrap={c.notifyToken} />;
  return (
    <TimezoneProvider tz={c.timezone}>
      <div className={`crm-app admin-ui ${geistSansAdmin.variable}`}>
        <DashboardProviders tz={c.timezone}>
          <NavAccessProvider hrefs={c.navHrefs}>
            <AppCurrencyProvider currency={c.currency}>
              <CrmShell
                hideSidebarOnMobile
                sidebarWidth={`${c.sidebarWidth}px`}
                brand={<AppBrand href="/dashboard" subtitle="Operations" />}
                sidebar={
                  <DashboardSidebar
                    user={c.user}
                    hasPin={c.hasPin}
                    repCoupon={c.repCoupon}
                    activity={c.activity}
                    initialWidth={c.sidebarWidth}
                    search={<DashboardSearch role={c.role} />}
                    orgSwitcher={orgSwitcher}
                    bell={bell}
                    clock={<DashboardClock cutoffHour={c.cutoffHour} routeStatus={<RouteLines {...c.route} />} />}
                  />
                }
                breadcrumbs={<DashboardBreadcrumbs />}
                center={
                  <MobileOnly>
                    <DashboardSearch role={c.role} />
                  </MobileOnly>
                }
                actions={
                  <DashboardActions
                    cutoffHour={c.cutoffHour}
                    hasPin={c.hasPin}
                    mobileChrome={
                      <>
                        {orgSwitcher}
                        {bell}
                      </>
                    }
                  />
                }
                footer={<DashboardFooter hasPin={c.hasPin} />}
                bottomNav={<DashboardBottomNav role={c.role} />}
              >
                <DashboardLive payments={c.seePayments} showRepCode={c.hasRepAllowance} ticketsBootstrap={c.ticketsToken} paymentsBootstrap={c.paymentsToken} />
                {children}
                {c.hasRepAllowance && <div aria-hidden data-editor-hidden className="h-20" />}
              </CrmShell>
            </AppCurrencyProvider>
          </NavAccessProvider>
        </DashboardProviders>
      </div>
    </TimezoneProvider>
  );
}
