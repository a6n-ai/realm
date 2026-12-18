import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { getPaymentConfigD1 } from "@/lib/settings/settings.d1";
import { listCodeIssuers as issuersD1, listStaffCodes as staffCodesD1 } from "@/lib/coupons/staff-codes.service.d1";
import { visible } from "@/lib/wire/viewer.d1";
export { STAFF_CODE_SORT_COLUMNS, type StaffCodeKind, type StaffCodeSortColumn } from "@/lib/coupons/staff-codes.service.d1";
/** Discount page helpers with the same names and arguments as the Postgres services, bound to the signed-in staff member and the Worker's D1 database. */
export const getPaymentConfig = () => getPaymentConfigD1(db);
export const listCodeIssuers = async () => issuersD1(db, await visible());
export const listStaffCodes = async (opts: Parameters<typeof staffCodesD1>[2]) => staffCodesD1(db, await visible(), opts);
export const canReadCustomers = () => can({ customer: ["read"] });
