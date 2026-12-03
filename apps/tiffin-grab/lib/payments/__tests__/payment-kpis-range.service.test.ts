// @vitest-db
import { describe, expect, it } from "vitest";
import { getPaymentKpis } from "../payments-list.service";

// The cards above the payments tabs get the page's whole query. A search opens the table to all dates, and a
// drill link can carry one end only: neither may reach the database as NaN.
describe("payment cards during a search or an open date range", () => {
  it.each([{ q: "anything" }, { from: "1700000000000" }, { to: "1700000000000" }])("answers for %o", async (sp) => {
    const { range } = await getPaymentKpis(sp);
    expect(Number.isFinite(range.from) && Number.isFinite(range.to)).toBe(true);
  });

  it("keeps the cards on the date range while the table searches all dates", async () => {
    expect((await getPaymentKpis({ q: "anything" } as { from?: string })).range).toEqual((await getPaymentKpis({})).range);
  });
});
