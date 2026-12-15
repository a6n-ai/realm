import { gt, lte } from "drizzle-orm";
import * as s from "@/db/d1/schema";

/** SQL twin of isCutoffPassed. */
export const cutoffPassedSql = (now: number) => lte(s.deliveries.cutoffAt, now);
/** Negation of cutoffPassedSql: the day can still change. */
export const cutoffOpenSql = (now: number) => gt(s.deliveries.cutoffAt, now);
