import { needsReviewRows } from "@/lib/analytics/metrics/needs-review";
import { getRevenueReport } from "@/lib/analytics/revenue.service";
import { getMoneyFormatter } from "@/lib/wire/settings.d1";
import { revenueWith } from "./revenue-core";

export const {
  revenueSources,
  revenueLayout,
  revenueRange,
  revenueKpis,
  revenueTrend,
  revenueCalendar,
  revenueOwed,
  revenueStatuses,
  revenueMethods,
  revenueDiscounts,
  revenueFree,
  revenueNeedsReview,
} = revenueWith({
  getMoneyFormatter,
  getRevenueReport,
  needsReviewRows,
});
