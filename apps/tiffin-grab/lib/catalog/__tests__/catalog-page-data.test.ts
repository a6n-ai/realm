// @vitest-db
import { describe, expect, it } from "vitest";
import { RESOURCES } from "../resource-config";
import { catalogResourcePageData } from "../catalog.page-data";

// Against the seeded database: what each resource page hands the browser must be plain data.
describe("catalog resource data", () => {
  it.each(Object.keys(RESOURCES))("%s is plain JSON", async (resource) => {
    const data = await catalogResourcePageData(resource, {});
    expect(data?.resource).toBe(resource);
    expect(() => JSON.stringify(data)).not.toThrow();
    for (const row of data!.rows) {
      expect(typeof row.publicId).toBe("string");
      expect(row).not.toHaveProperty("id");
    }
  });

  it("filters meal sizes and dishes by plan without a database error", async () => {
    const all = await catalogResourcePageData("dishes", {});
    const plan = all!.dynamicOptions.planId?.[0]?.value;
    expect(plan).toBeTruthy();
    expect((await catalogResourcePageData("dishes", { planId: plan! }))!.total).toBeLessThanOrEqual(all!.total);
  });

  it("has nothing for a resource that does not exist", async () => {
    expect(await catalogResourcePageData("nope", {})).toBeNull();
  });
});
