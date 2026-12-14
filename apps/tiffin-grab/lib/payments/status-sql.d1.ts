import { inArray, isNull, sql } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import type { PaymentStatus } from "./status";

export const paymentStatusIn = (list: readonly PaymentStatus[]) =>
  list.length ? inArray(s.payments.status, [...list]) : sql`1 = 0`;

/** Add-on payments carry `addonRequest` and settle through the add-on path, never verifyPayment; plan payments do not. */
export const planPaymentSql = isNull(s.payments.addonRequest);
