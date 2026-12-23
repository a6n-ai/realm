import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { assertOrderVisible as assertVisibleD1 } from "@/lib/orders/orders.service.d1";
import { findRenewableOrder as findD1, readOrderPrefill as readD1 } from "@/lib/orders/order-prefill.service.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";
/** Order prefill readers with the PG names and arguments, bound to the Worker's D1 database. The visible clients default to the signed-in staff member's. */
const mine = async (visible?: Visible) => visible ?? (await resolveSessionVisibleOrgIds(await getSession()));
export const assertOrderVisible = async (orderId: string, visible?: Visible) => assertVisibleD1(db, orderId, await mine(visible));
export const findRenewableOrder = async (customerId: string, visible?: Visible) => findD1(db, customerId, await mine(visible));
export const readOrderPrefill = async (orderId: string, visible?: Visible) => readD1(db, orderId, await mine(visible));
