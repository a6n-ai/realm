import { describe, expect, it } from "vitest";
import { audienceValue, parseAudienceValue } from "./audience-value";

describe("audience value", () => {
  it("reads the three kinds the audience hook understands", () => {
    expect(parseAudienceValue("active_customers")).toEqual({ kind: "active" });
    expect(parseAudienceValue("group:grp_1")).toEqual({ kind: "group", groupId: "grp_1" });
    expect(parseAudienceValue('segment:{"minOrderCount":3}')).toEqual({ kind: "segment", segment: { minOrderCount: 3 } });
  });

  it("treats empty, unknown and broken values as nothing chosen", () => {
    for (const v of [null, "", "everyone", "segment:{not json", "segment:[1]", "group:"]) expect(parseAudienceValue(v)).toEqual({ kind: "none" });
  });

  it("writes the value back the way the hook reads it", () => {
    expect(audienceValue({ kind: "none" })).toBeNull();
    expect(audienceValue({ kind: "active" })).toBe("active_customers");
    expect(audienceValue({ kind: "group", groupId: "grp_1" })).toBe("group:grp_1");
    expect(audienceValue({ kind: "segment", segment: { minOrderCount: 3, lastOrderAfter: 5 } })).toBe('segment:{"minOrderCount":3,"lastOrderAfter":5}');
  });

  it("keeps only the segment fields the resolver knows and drops blanks", () => {
    expect(audienceValue({ kind: "segment", segment: { minOrderCount: undefined, minTotalSpend: 40, extra: 1 } as never })).toBe('segment:{"minTotalSpend":40}');
    expect(audienceValue({ kind: "group", groupId: "" })).toBeNull();
  });

  it("writes nothing for a segment with no filters, since that would mean every past customer", () => {
    expect(audienceValue({ kind: "segment", segment: {} })).toBeNull();
    expect(audienceValue({ kind: "segment", segment: { minOrderCount: undefined, extra: 1 } as never })).toBeNull();
  });

  it("round-trips", () => {
    const v = audienceValue({ kind: "segment", segment: { minOrderCount: 2, minTotalSpend: 10, lastOrderAfter: 99 } });
    expect(parseAudienceValue(v)).toEqual({ kind: "segment", segment: { minOrderCount: 2, minTotalSpend: 10, lastOrderAfter: 99 } });
  });
});
