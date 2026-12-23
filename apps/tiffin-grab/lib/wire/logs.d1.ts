import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { listCustomerActivitiesPageD1 } from "@/lib/customer-activity/customer-activities-list.service.d1";
import { listOrderActivitiesPageD1 } from "@/lib/order-activity/order-activities-list.service.d1";
import { visible } from "@/lib/wire/viewer.d1";
/** Settings logs with the same names and arguments as the Postgres services, bound to the signed-in staff member and the Worker's D1 database. */
type Rest<F> = F extends (db: never, visible: never, ...r: infer R) => unknown ? R : never;
export const listOrderActivitiesPage = async (...a: Rest<typeof listOrderActivitiesPageD1> extends [boolean, ...infer R] ? R : never) =>
  listOrderActivitiesPageD1(db, await visible(), await can({ finance: ["read"] }), ...a);
export const listCustomerActivitiesPage = async (...a: Rest<typeof listCustomerActivitiesPageD1> extends [boolean, ...infer R] ? R : never) =>
  listCustomerActivitiesPageD1(db, await visible(), await can({ finance: ["read"] }), ...a);
