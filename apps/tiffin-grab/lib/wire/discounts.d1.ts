import { db } from "@/db/d1/client";
import { and, eq, inArray } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { createCouponPricing } from "@/lib/coupons/coupon-pricing.d1";
import { createCoupon, issueRepCode as issueRepCodeD1, updateCoupon, type CouponWriteValues } from "@/lib/coupons/coupons.service.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { getAppSettingsD1, getDiscountPolicyD1, saveSettingD1 } from "@/lib/settings/settings.d1";
import { STAFF_ROLES } from "@/lib/roles";
import type { DiscountPolicy } from "@/db/schema/types";
import { getPaymentConfigD1 } from "@/lib/settings/settings.d1";
import { listCodeIssuers as issuersD1, listStaffCodes as staffCodesD1 } from "@/lib/coupons/staff-codes.service.d1";
import { visible } from "@/lib/wire/viewer.d1";
export { STAFF_CODE_SORT_COLUMNS, type StaffCodeKind, type StaffCodeSortColumn } from "@/lib/coupons/staff-codes.service.d1";
/** Discount page helpers with the same names and arguments as the Postgres services, bound to the signed-in staff member and the Worker's D1 database. */
export const getPaymentConfig = () => getPaymentConfigD1(db);
export const listCodeIssuers = async () => issuersD1(db, await visible());
export const listStaffCodes = async (opts: Parameters<typeof staffCodesD1>[2]) => staffCodesD1(db, await visible(), opts);
export const canReadCustomers = () => can({ customer: ["read"] });
const audit = async (e: { entity: string; entityPublicId: string; operation: "create" | "update" | "delete"; changes: Record<string, unknown> }) =>
  recordAuditD1(db, { ...e, createdBy: await currentUserId() });
export const couponsService = {
  create: async (values: Parameters<typeof createCoupon>[1]) => createCoupon(db, values, await currentUserId(), { audit }),
  update: async (publicId: string, values: CouponWriteValues) => updateCoupon(db, publicId, values, await currentUserId(), { audit }),
  repUsesToday: (_conn: unknown, ownerUserId: string, istDate: string) => createCouponPricing(db, { discountPolicy: () => getDiscountPolicyD1(db) }).repUsesToday(ownerUserId, istDate),
  issueRepCode: (input: Parameters<typeof issueRepCodeD1>[1]) => issueRepCodeD1(db, input),
};
export const getDiscountPolicy = () => getDiscountPolicyD1(db);
export const setDiscountPolicy = async (policy: DiscountPolicy) => saveSettingD1(db, { discountPolicy: policy }, await currentUserId());
export const repAllowanceZone = async () => (await getAppSettingsD1(db)).timezone;
/** Active, non-system staff: who can hold a rep allowance. */
export const activeStaffWhere = () => and(inArray(s.users.role, STAFF_ROLES), eq(s.users.isSystem, false), eq(s.users.status, "active"));
export { recordCouponGroupAction } from "@/lib/wire/groups-wallet.d1";
