import type { Bound } from "@/lib/runtime/bound";
import type { Tone } from "@/components/dashboard/analytics/chart-math";
import { inquiriesHref } from "@/lib/analytics/drill";
import { reachedStages } from "@/lib/analytics/lead-funnel";
import type { getLeadStats, getLeadsByStage, getLostReasonBreakdown, getRenewalsByRound, getSourcePerformance } from "@/lib/analytics/leads.service.d1";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { buildSourceFlow } from "@/lib/analytics/source-flow";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  getLeadStats: Bound<typeof getLeadStats>;
  getLeadsByStage: Bound<typeof getLeadsByStage>;
  getLostReasonBreakdown: Bound<typeof getLostReasonBreakdown>;
  getRenewalsByRound: Bound<typeof getRenewalsByRound>;
  getSourcePerformance: Bound<typeof getSourcePerformance>;
};


// The caller has already passed inquiry:read.
const STAGE_TONE: Record<string, Tone> = { new: "c2", contacted: "c3", follow_up: "c5", converted: "success", lost: "destructive" };
const STAGE_NAME: Record<string, string> = { new: "Lead", contacted: "Responded", follow_up: "Follow-up", converted: "Took plan/trial" };

function leadsSources(d: Deps, scope: AnalyticsScope) {
  return { scope, performance: once(() => d.getSourcePerformance(scope)) };
}
type Sources = ReturnType<typeof leadsSources>;

async function leadsStats(d: Deps, { scope }: Sources): Promise<StatWire[]> {
  const s = await d.getLeadStats(scope);
  return [
    { label: "Total leads", value: s.total, hint: `Inquiries received · ${DATE_BASIS_LABEL.leads}`, href: inquiriesHref(scope, {}), badge: "In range", badgeTone: "neutral" },
    {
      label: "Converted",
      value: s.converted,
      hint: `Inquiries that became an order · ${DATE_BASIS_LABEL.leads}`,
      href: inquiriesHref(scope, { stage: "converted" }),
      badge: "Won",
      badgeTone: "ok",
      footnote: s.total === 0 ? undefined : { label: "Conversion rate", value: `${s.conversionRatePct}%` },
    },
    {
      label: "Lost",
      value: s.lost,
      hint: `Inquiries marked lost · ${DATE_BASIS_LABEL.leads}`,
      href: inquiriesHref(scope, { stage: "lost" }),
      tone: s.lost > 0 ? "warn" : undefined,
      badge: "Lost",
      badgeTone: s.lost > 0 ? "warn" : "neutral",
    },
    {
      label: "Direct buyers",
      value: s.direct,
      hint: `Bought a plan without a lead · ${DATE_BASIS_LABEL.leads}`,
      href: inquiriesHref(scope, {}),
      badge: "Direct",
      badgeTone: "brand",
    },
  ];
}

async function leadsStages(d: Deps, { scope }: Sources) {
  const rows = await d.getLeadsByStage(scope);
  const counts = Object.fromEntries(rows.map((r) => [r.key, r.n]));
  return {
    steps: reachedStages(counts).map(({ key, reached }, i) => ({
      label: i === 0 ? "All leads" : STAGE_NAME[key]!,
      value: reached,
      tone: STAGE_TONE[key],
      // Only the ends match a stage filter exactly; middle steps also count leads that moved on.
      href: i === 0 ? inquiriesHref(scope, {}) : key === "converted" ? inquiriesHref(scope, { stage: key }) : undefined,
    })),
    lost: counts.lost ?? 0,
    lostHref: inquiriesHref(scope, { stage: "lost" }),
  };
}

const leadsFlow = async (d: Deps, { performance }: Sources) => buildSourceFlow(await performance());

async function leadsBySource(d: Deps, { scope, performance }: Sources) {
  const rows = await performance();
  return rows.map((r) => ({ label: r.source, n: r.total, meta: `${r.converted} converted · ${r.conversionRatePct}%`, href: inquiriesHref(scope, { source: r.key }) }));
}

async function leadsLostReasons(d: Deps, { scope }: Sources) {
  const rows = await d.getLostReasonBreakdown(scope);
  const of = (kind: "lead" | "renewal") => rows.filter((r) => r.kind === kind).map((r) => ({ label: r.reason, n: r.n }));
  return { leads: of("lead"), renewals: of("renewal") };
}

async function leadsRenewalRounds(d: Deps, { scope }: Sources) {
  const rows = await d.getRenewalsByRound(scope);
  return rows.map((r) => ({
    label: r.round === 4 ? "Renewal 4 or later" : `Renewal ${r.round}`,
    n: r.due,
    meta: r.due > 0 ? `${r.renewed} renewed · ${r.ratePct}%` : undefined,
  }));
}

/** The page's data over whichever store `deps` read. */
export const leadsWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    leadsSources: bind(leadsSources),
    leadsStats: bind(leadsStats),
    leadsStages: bind(leadsStages),
    leadsFlow: bind(leadsFlow),
    leadsBySource: bind(leadsBySource),
    leadsLostReasons: bind(leadsLostReasons),
    leadsRenewalRounds: bind(leadsRenewalRounds),
  };
};

export type LeadsPage = ReturnType<typeof leadsWith>;
