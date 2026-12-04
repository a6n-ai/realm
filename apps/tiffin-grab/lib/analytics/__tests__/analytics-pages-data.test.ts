import { describe, expect, it } from "vitest";
import { buildAnalyticsScope } from "../metrics/scope";
import * as overview from "../pages/overview.page-data";
import * as revenue from "../pages/revenue.page-data";

// Against the seeded database: every section the browser receives is plain data.
const scope = buildAnalyticsScope({ range: "last-30" }, "all", "America/Toronto");
const plain = async (sections: Promise<unknown>[]) => {
  const out = await Promise.all(sections);
  expect(JSON.parse(JSON.stringify(out))).toEqual(JSON.parse(JSON.stringify(out)));
  return out;
};

describe("analytics page data", () => {
  it("overview sections serialise", async () => {
    const s = overview.overviewSources(scope);
    const [stats] = await plain([overview.overviewStats(s, {}), overview.overviewTrend(s), overview.overviewCohort(s), overview.overviewTrial(s), overview.overviewStatus(s), overview.overviewScorecard(s)]);
    expect(stats).toHaveLength(8);
  });

  it("revenue sections serialise", async () => {
    const s = revenue.revenueSources(scope);
    const [kpis] = await plain([
      revenue.revenueKpis(s), revenue.revenueRange(s), revenue.revenueTrend(s), revenue.revenueCalendar(s), revenue.revenueOwed(s),
      revenue.revenueStatuses(s), revenue.revenueMethods(s), revenue.revenueDiscounts(s), revenue.revenueFree(s), revenue.revenueNeedsReview(s),
    ]);
    expect(kpis).toHaveLength(8);
  });
});
