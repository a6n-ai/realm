import { getByCategory, getByPlan, getByZone, getComplaintDaily, getComplaintKpis, getNeedsAttention, getPriorityMix, getRepeatCustomers, getStatusMix, getTopIssues } from "@/lib/analytics/complaints.service";
import { complaintsWith } from "./complaints-core";

export const {
  complaintsLayout,
  complaintsKpis,
  complaintsAttention,
  complaintsCalendar,
  complaintsCategories,
  complaintsSubcategories,
  complaintsStatuses,
  complaintsRepeats,
  complaintsPlans,
  complaintsZones,
} = complaintsWith({
  getByCategory,
  getByPlan,
  getByZone,
  getComplaintDaily,
  getComplaintKpis,
  getNeedsAttention,
  getPriorityMix,
  getRepeatCustomers,
  getStatusMix,
  getTopIssues,
});
