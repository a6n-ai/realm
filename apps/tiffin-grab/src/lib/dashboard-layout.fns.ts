import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { zonedDateIso } from "@foundry/commons";
import { can } from "@/lib/auth/guards";
import { getActiveRoleLabel } from "@/lib/auth/org-access";
import { allowedNavHrefs } from "@/lib/nav/nav-permissions";
import { getAppSettings } from "@/lib/settings";
import { getDiscountPolicy } from "@/lib/coupons/discount-policy-settings";
import { getMemberOrganizations } from "@/lib/services/organizations.service";
import { couponsService, type RepCouponToday } from "@/lib/coupons/coupons.service";
import { repAllowanceFor } from "@/lib/coupons/rep-allowance";
import { newActivity } from "@/lib/services/section-seen.service";
import { getFeed } from "@/lib/notifications/feed";
import { mintRealtimeTokens } from "@/lib/realtime/mint";
import { notifyChannel } from "@/lib/realtime/notify";
import { PAYMENTS_INBOX, TICKETS_INBOX } from "@/lib/realtime/inbox";
import { SIDEBAR_WIDTH_COOKIE, parseSidebarWidth } from "@/components/dashboard/sidebar-width";
import { requestNow } from "@/lib/dates/request-now";
import { getNextPushLine, getRouteLine } from "@/lib/optimoroute/today-status";
import { staffSession } from "./guarded";

const cookie = (name: string) => new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(getRequestHeader("cookie") ?? "")?.[1];

/** Run before any child loader: loaders run in parallel, so the layout's redirect would lose to a child's refusal. */
export const checkStaffGate = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await staffSession();
  return { userId: session.user.id };
});

/** The result reaches the browser whole, so it carries only what the shell shows. */
export const loadDashboardContext = createServerFn({ method: "GET" }).handler(async () => {
  const { session, user } = await staffSession();
  const role = session.user.role;
  const loadRepCoupon = async (): Promise<{ hasRepAllowance: boolean; repCoupon: RepCouponToday | null }> => {
    const hasRepAllowance = repAllowanceFor(await getDiscountPolicy(), session.user.id) != null;
    const repCoupon = hasRepAllowance
      ? await couponsService.getTodayRepCoupon(session.user.id, zonedDateIso(requestNow(), (await getAppSettings()).timezone))
      : null;
    return { hasRepAllowance, repCoupon };
  };
  const notify = notifyChannel(session.user.id);
  const [seePayments, navHrefs] = await Promise.all([can({ finance: ["manage"] }), allowedNavHrefs()]);
  const channels = [notify, TICKETS_INBOX, ...(seePayments ? [PAYMENTS_INBOX] : [])];
  const [{ timezone, cutoffHour, currency }, organizations, activity, { hasRepAllowance, repCoupon }, feed, tokens, roleLabel, today, next] = await Promise.all([
    getAppSettings(),
    getMemberOrganizations(session),
    newActivity(),
    loadRepCoupon(),
    getFeed(user.id),
    mintRealtimeTokens(channels),
    getActiveRoleLabel(),
    getRouteLine(),
    getNextPushLine(),
  ]);
  return {
    userId: session.user.id,
    role,
    user: { email: user.email ?? session.user.email ?? "", role: roleLabel ?? role, name: user.name ?? null, image: user.image ?? null },
    hasPin: Boolean(user.pinHash),
    activeOrganizationId: session.session.activeOrganizationId,
    organizations,
    navHrefs,
    seePayments,
    hasRepAllowance,
    repCoupon,
    activity,
    feed,
    notifyToken: tokens[notify],
    ticketsToken: tokens[TICKETS_INBOX],
    paymentsToken: tokens[PAYMENTS_INBOX],
    timezone,
    cutoffHour,
    currency,
    sidebarWidth: parseSidebarWidth(cookie(SIDEBAR_WIDTH_COOKIE)),
    route: { today, next },
  };
});
