import { inArray, sql } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import type { OrderStatus } from "./status";

export const orderStatusIn = (list: readonly OrderStatus[]) =>
  list.length ? inArray(s.orders.status, [...list]) : sql`1 = 0`;
