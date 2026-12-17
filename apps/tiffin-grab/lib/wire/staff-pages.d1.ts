import { db } from "@/db/d1/client";
import { customerListDataD1, customerStatsD1, customersFrameD1, newCustomerDataD1, pendingInvitesD1 } from "@/lib/customers/customers-list.page-data.d1";
import { ordersListD1 } from "@/lib/orders/orders-list.page-data.d1";
import { overviewD1 } from "@/lib/overview/overview.page-data.d1";
import { renewalCountsD1, renewalCustomerPageDataD1, renewalPlanListD1, renewalsFrameD1, renewedCustomerListD1 } from "@/lib/renewals/renewals.page-data.d1";

/** Staff page-data with the same names and arguments as the Postgres page-data files, bound to the Worker's D1 database. */

// The OptimoRoute key is a server-only env var; the page only learns whether it is set.
const hasOptimoKey = () => Boolean(process.env.OPTIMOROUTE_API_KEY?.trim());

export const overviewPageData: ReturnType<typeof overviewD1>["overviewPageData"] = (...args) => overviewD1(db, hasOptimoKey()).overviewPageData(...args);

export const customersFrame = customersFrameD1;
export const pendingInvites = pendingInvitesD1;
export const customerStats = (...a: [Parameters<typeof customerStatsD1>[1]]) => customerStatsD1(db, ...a);
export const customerListData = (...a: [Parameters<typeof customerListDataD1>[1], boolean]) => customerListDataD1(db, ...a);
export const newCustomerData = () => newCustomerDataD1(db);

export const ordersPageData: ReturnType<typeof ordersListD1>["ordersPageData"] = (...args) => ordersListD1(db).ordersPageData(...args);

export const renewalsFrame = (...a: [Parameters<typeof renewalsFrameD1>[1]]) => renewalsFrameD1(db, ...a);
export const renewalCounts = (...a: [Parameters<typeof renewalCountsD1>[1]]) => renewalCountsD1(db, ...a);
export const renewalPlanList = (...a: [Parameters<typeof renewalPlanListD1>[1], number, number]) => renewalPlanListD1(db, ...a);
export const renewedCustomerList = (...a: [Parameters<typeof renewedCustomerListD1>[1], number, number]) => renewedCustomerListD1(db, ...a);
export const renewalCustomerPageData = (...a: [string]) => renewalCustomerPageDataD1(db, ...a);
