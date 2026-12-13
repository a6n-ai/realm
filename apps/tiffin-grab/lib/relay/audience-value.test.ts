import { describe, expect, it } from "vitest";
import { audienceValue, emptySelection, parseAudienceValue } from "./audience-value";

const sel = (over: Partial<ReturnType<typeof emptySelection>>) => ({ ...emptySelection(), ...over });

describe("parseAudienceValue", () => {
  it("reads the three single-source forms saved by earlier campaigns", () => {
    expect(parseAudienceValue("active_customers")).toEqual(sel({ active: true }));
    expect(parseAudienceValue("group:grp_1")).toEqual(sel({ groups: ["grp_1"] }));
    expect(parseAudienceValue('segment:{"minOrderCount":3}')).toEqual(sel({ segment: { minOrderCount: 3 } }));
  });

  it("reads anything else as nothing chosen", () => {
    for (const v of [null, "", "everyone", "segment:{not json", "segment:[1]", "group:", "mix:{broken", "mix:[1]", "mix:null"]) {
      expect(parseAudienceValue(v)).toEqual(emptySelection());
    }
  });

  it("drops ids that are not strings", () => {
    expect(parseAudienceValue('mix:{"l":["ctl_a",3,null],"g":"nope"}')).toEqual(sel({ lists: ["ctl_a"] }));
  });
});

describe("audienceValue", () => {
  it("is null when nothing is chosen", () => {
    expect(audienceValue(emptySelection())).toBeNull();
    expect(audienceValue(sel({ segment: {} }))).toBeNull();
    expect(audienceValue(sel({ segment: { minOrderCount: undefined, extra: 1 } as never }))).toBeNull();
  });

  it("holds several sources at once and reads them back", () => {
    const chosen = sel({ active: true, lists: ["ctl_a", "ctl_b"], groups: ["grp_1"], segment: { minOrderCount: 2, lastOrderAfter: 99 } });
    const value = audienceValue(chosen)!;
    expect(value.startsWith("mix:")).toBe(true);
    expect(parseAudienceValue(value)).toEqual(chosen);
  });

  it("fits Relay's 1000 characters with 30 lists, 10 groups and a full segment", () => {
    const id = (p: string, i: number) => `${p}_${String(i).padStart(12, "x")}`;
    const value = audienceValue(
      sel({
        active: true,
        lists: Array.from({ length: 30 }, (_, i) => id("ctl", i)),
        groups: Array.from({ length: 10 }, (_, i) => id("cgg", i)),
        segment: { minOrderCount: 100, minTotalSpend: 100000, lastOrderAfter: 1_800_000_000_000 },
      }),
    )!;
    expect(value.length).toBeLessThanOrEqual(1000);
  });
});
