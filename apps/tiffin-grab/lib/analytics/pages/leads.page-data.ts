import { getLeadStats, getLeadsByStage, getLostReasonBreakdown, getRenewalsByRound, getSourcePerformance } from "@/lib/analytics/leads.service";
import { leadsWith } from "./leads-core";

export const {
  leadsSources,
  leadsStats,
  leadsStages,
  leadsFlow,
  leadsBySource,
  leadsLostReasons,
  leadsRenewalRounds,
} = leadsWith({
  getLeadStats,
  getLeadsByStage,
  getLostReasonBreakdown,
  getRenewalsByRound,
  getSourcePerformance,
});
