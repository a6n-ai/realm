import { isCustomerRole } from "@/lib/roles";
import "@/app/styles/app.css";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getSession } from "@/lib/auth/session";
import { getAppSettings } from "@/lib/settings";
import { requireActiveUser } from "@/lib/account/current-user";
import { walletService } from "@/lib/wallet/wallet.service";
import { displayBalance } from "@/lib/wallet/display-balance";
import { ticketsService } from "@/lib/support/tickets.service";
import { CustomerShell } from "@/components/customer/shell/customer-shell";
import { AppCurrencyProvider } from "@/components/app-currency";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { MotionProvider } from "@/components/motion/motion-provider";
import { Suspense } from "react";
import { ReviewNudge } from "./me/review-nudge";
import { ConsentNudge } from "@/components/customer/consent-nudge";
import { OrbNavOverlay } from "@/components/customer/orb-loading";
import { mintRealtimeTokens } from "@/lib/realtime/mint";
import { notifyChannel } from "@/lib/realtime/notify";
import { cookies, headers } from "next/headers";
import { customerModes } from "@/lib/mode/customer-modes";
import { isRenewRoute, resolveMode } from "@/lib/mode/resolve";
import { openModes } from "@/lib/mode/open-modes";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { siteForPlanType } from "@/lib/brand";

// Every page under here is auth-gated (getSession() reads headers()), so none can
// ever actually be static — this stops Next from wastefully rendering all of them
// once at build time only to discard the result.
export const dynamic = "force-dynamic";

export default async function CustomerLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session?.user) redirect("/login");
  if (!isCustomerRole(session.user.role)) redirect("/dashboard");

  const user = await requireActiveUser(session.user.id);

  const notify = notifyChannel(user.publicId);
  const [{ timezone, cutoffHour, currency }, coinBalance, staffReplies, realtimeTokens] = await Promise.all([
    getAppSettings(),
    displayBalance(user.id),
    ticketsService.latestStaffReplies(user.id),
    mintRealtimeTokens([notify]),
  ]);
  const coinValue = await walletService.moneyValue(coinBalance, currency);
  const modes = await customerModes(user.id);
  const route = (await headers()).get("x-route") ?? "/me";
  const open = isRenewRoute(route) ? await openModes(await resolveRequestOrg()) : undefined;
  const mode = resolveMode((await headers()).get("host"), await cookies(), modes, route, open);

  return (
    <div className="crm-app customer-app" data-mode={mode} data-site={siteForPlanType(mode)}>
      <AppCurrencyProvider currency={currency}>
      <TimezoneProvider tz={timezone}>
        <MotionProvider>
          {/* Top-bar review request on every customer page; streams in, never blocks the shell. */}
          <Suspense fallback={null}><ReviewNudge /></Suspense>
          <ConsentNudge />
          <OrbNavOverlay />
          <CustomerShell
            coinBalance={coinBalance}
            coinValue={coinValue}
            cutoffHour={cutoffHour}
            userPublicId={user.publicId}
            userName={user.name ?? null}
            userImage={user.image ?? null}
            staffReplies={staffReplies}
            notifyBootstrap={realtimeTokens[notify]}
            mode={mode}
            showModeSwitch={modes.length > 1}
          >
            {children}
          </CustomerShell>
        </MotionProvider>
      </TimezoneProvider>
      </AppCurrencyProvider>
    </div>
  );
}
