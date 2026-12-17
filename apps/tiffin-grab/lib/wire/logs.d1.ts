import { db } from "@/db/d1/client";
import { listCustomerActivitiesPageD1 } from "@/lib/customer-activity/customer-activities-list.service.d1";
import { listOrderActivitiesPageD1 } from "@/lib/order-activity/order-activities-list.service.d1";
/** Settings logs with the same names and arguments as the Postgres services, bound to the Worker's D1 database. */
export const listOrderActivitiesPage = (...a: Parameters<typeof listOrderActivitiesPageD1> extends [unknown, ...infer R] ? R : never) => listOrderActivitiesPageD1(db, ...a);
export const listCustomerActivitiesPage = (...a: Parameters<typeof listCustomerActivitiesPageD1> extends [unknown, ...infer R] ? R : never) => listCustomerActivitiesPageD1(db, ...a);
