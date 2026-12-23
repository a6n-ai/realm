import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { getActiveRoleLabel } from "@/lib/auth/org-access.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { getTodayRepCoupon } from "@/lib/coupons/coupons.service.d1";
import { getDiscountPolicyD1 } from "@/lib/coupons/discount-policy-settings.d1";
import { allowedNavHrefs } from "@/lib/nav/nav-permissions.d1";
import { getNextPushLineD1, getRouteLineD1 } from "@/lib/optimoroute/today-status.d1";
import { getMemberOrganizations as getMemberOrganizationsD1 } from "@/lib/services/organizations.service.d1";
import { newActivity as newActivityD1 } from "@/lib/services/section-seen.service.d1";
import { getAppSettings } from "./settings.d1";
import { getFeed } from "./notifications.d1";
import { mintRealtimeTokens } from "./realtime.d1";

/** What the staff layout reads, with the Postgres names and arguments, on D1. */
export { allowedNavHrefs, can, getActiveRoleLabel, getAppSettings, getFeed, mintRealtimeTokens };

// The OptimoRoute key is a server-only env var; the sidebar only learns whether it is set.
const hasOptimoKey = () => Boolean(process.env.OPTIMOROUTE_API_KEY?.trim());

export const getDiscountPolicy = () => getDiscountPolicyD1(db);
export const getMemberOrganizations = (session: { user: { id: string } }) => getMemberOrganizationsD1(db, session.user.id);
export const getRouteLine = () => getRouteLineD1(db, hasOptimoKey());
export const getNextPushLine = () => getNextPushLineD1(db, hasOptimoKey());

export async function newActivity() {
  const session = await getSession();
  return newActivityD1(db, session?.user.id ?? null, await resolveSessionVisibleOrgIds(session));
}

export const couponsService = {
  getTodayRepCoupon: (ownerId: string, istDate: string) => getTodayRepCoupon(db, { discountPolicy: () => getDiscountPolicyD1(db) }, ownerId, istDate),
};
