import { and, eq, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { LOST_REASON_LABELS } from "@/lib/inquiries/lost-reason";
import { ratePct } from "@/lib/money";
import { orgScope } from "@/lib/tenant/org-scope.d1";
import { dateWhere, intCount, noOrgs } from "./metrics/scope.d1";
import {
  activityScopeWhere,
  firstSaleSql,
  inquiryFacetsWhere,
  lostSql,
  newLeadsSql,
  renewalNumberSql,
  renewalsDueSql,
  renewedSql,
} from "./round-metrics.d1";

export type LeadStats = { total: number; converted: number; direct: number; lost: number; conversionRatePct: number };

/** Inquiries have their own nullable organization_id: unstamped ones appear under All clients only. */
export function leadWhere(scope: AnalyticsScope): SQL | undefined {
  const parts: (SQL | undefined)[] = [
    dateWhere(s.inquiries.createdAt, { fromMs: scope.fromMs, toMs: scope.toMs }),
    orgScope(s.inquiries.organizationId, scope.orgIds),
    inquiryFacetsWhere(scope),
  ];
  const defined = parts.filter((p): p is SQL => p != null);
  return defined.length ? and(...defined) : undefined;
}

const countWhere = (cond: SQL) => sql<number>`cast(coalesce(sum(case when ${cond} then 1 else 0 end), 0) as integer)`;

// Counts of inquiry activities in range, so a lead, conversion or loss is counted on the day it happened.
export async function getLeadStats(db: Db, scope: AnalyticsScope): Promise<LeadStats> {
  if (noOrgs(scope)) return { total: 0, converted: 0, direct: 0, lost: 0, conversionRatePct: 0 };
  const [row] = await db
    .select({
      total: countWhere(newLeadsSql),
      converted: countWhere(firstSaleSql("lead")),
      direct: countWhere(firstSaleSql("direct")),
      lost: countWhere(lostSql("lead")),
    })
    .from(s.inquiryActivities)
    .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
    .where(activityScopeWhere(scope));
  const stats = {
    total: Number(row?.total ?? 0),
    converted: Number(row?.converted ?? 0),
    direct: Number(row?.direct ?? 0),
    lost: Number(row?.lost ?? 0),
  };
  return {
    ...stats,
    conversionRatePct: stats.total > 0 ? ratePct(stats.converted, stats.total) : 0,
  };
}

const STAGE_LABELS: Record<string, string> = {
  new: "Lead",
  contacted: "Responded",
  quoted: "Follow-up",
  follow_up: "Follow-up",
  converted: "Took plan/trial",
  lost: "Lost",
};

export async function getLeadsByStage(db: Db, scope: AnalyticsScope) {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({ stage: s.inquiries.stage, n: intCount })
    .from(s.inquiries)
    .where(leadWhere(scope))
    .groupBy(s.inquiries.stage);
  return rows.map((r) => ({ stage: STAGE_LABELS[r.stage] ?? r.stage, key: r.stage, n: Number(r.n) }));
}

export type LostReasonRow = { kind: "lead" | "renewal"; reason: string; n: number };

export async function getLostReasonBreakdown(db: Db, scope: AnalyticsScope): Promise<LostReasonRow[]> {
  if (noOrgs(scope)) return [];
  const kind = sql<"lead" | "renewal">`case when ${lostSql("lead")} then 'lead' else 'renewal' end`;
  const rows = await db
    .select({ kind, reason: s.inquiryActivities.lostReason, n: intCount })
    .from(s.inquiryActivities)
    .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
    .where(and(or(lostSql("lead"), lostSql("renewal")), activityScopeWhere(scope)))
    .groupBy(kind, s.inquiryActivities.lostReason);
  return rows
    .filter((r) => r.reason != null)
    .map((r) => ({ kind: r.kind, reason: LOST_REASON_LABELS[r.reason!] ?? r.reason!, n: Number(r.n) }));
}

export type SourcePerf = {
  key: string;
  source: string;
  total: number;
  converted: number;
  direct: number;
  lost: number;
  conversionRatePct: number;
};

export async function getSourcePerformance(db: Db, scope: AnalyticsScope): Promise<SourcePerf[]> {
  if (noOrgs(scope)) return [];
  const rows = await db
    .select({
      key: s.leadSources.key,
      source: s.leadSources.label,
      total: countWhere(newLeadsSql),
      converted: countWhere(firstSaleSql("lead")),
      direct: countWhere(firstSaleSql("direct")),
      lost: countWhere(lostSql("lead")),
    })
    .from(s.inquiryActivities)
    .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
    .innerJoin(s.leadSources, eq(s.inquiries.sourceId, s.leadSources.id))
    .where(activityScopeWhere(scope))
    .groupBy(s.leadSources.key, s.leadSources.label)
    .orderBy(sql`coalesce(sum(case when ${newLeadsSql} then 1 else 0 end), 0) desc`);
  return rows.map((r) => {
    const total = Number(r.total);
    const converted = Number(r.converted);
    return {
      key: r.key,
      source: r.source,
      total,
      converted,
      direct: Number(r.direct),
      lost: Number(r.lost),
      conversionRatePct: total > 0 ? ratePct(converted, total) : 0,
    };
  });
}

export type RenewalRound = { round: 1 | 2 | 3 | 4; due: number; renewed: number; ratePct: number | null };

/** Round 1 is the first sale, round N is "Renewal N-1"; round 4 is every round from 4 on. */
export async function getRenewalsByRound(db: Db, scope: AnalyticsScope): Promise<RenewalRound[]> {
  if (noOrgs(scope)) return ([1, 2, 3, 4] as const).map((round) => ({ round, due: 0, renewed: 0, ratePct: null }));
  const rows = await db
    .select({ round: renewalNumberSql, due: countWhere(renewalsDueSql), renewed: countWhere(renewedSql) })
    .from(s.inquiryActivities)
    .innerJoin(s.inquiries, eq(s.inquiries.id, s.inquiryActivities.inquiryId))
    .innerJoin(s.orders, eq(s.orders.id, s.inquiryActivities.orderId))
    .where(and(or(renewalsDueSql, renewedSql), activityScopeWhere(scope)))
    .groupBy(renewalNumberSql);
  return ([1, 2, 3, 4] as const).map((round) => {
    const r = rows.find((x) => Number(x.round) === round);
    const due = Number(r?.due ?? 0);
    const renewed = Number(r?.renewed ?? 0);
    return { round, due, renewed, ratePct: due > 0 ? ratePct(renewed, due) : null };
  });
}
