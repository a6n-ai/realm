import { describe, expect, it } from "vitest";
import { pickLive, promotionStatus } from "../live";

const p = (o: Partial<{ active: boolean; startsOn: string | null; endsOn: string | null; priority: number; updatedAt: number }>) => ({ active: true, startsOn: null, endsOn: null, priority: 0, updatedAt: 0, ...o });

describe("promotionStatus", () => {
  it("is live inside an inclusive window", () => {
    expect(promotionStatus(p({ startsOn: "2026-12-01", endsOn: "2026-12-13" }), "2026-12-13")).toBe("live");
    expect(promotionStatus(p({ startsOn: "2026-12-13" }), "2026-12-13")).toBe("live");
  });
  it("is scheduled, ended or off", () => {
    expect(promotionStatus(p({ startsOn: "2026-12-14" }), "2026-12-13")).toBe("scheduled");
    expect(promotionStatus(p({ endsOn: "2026-12-12" }), "2026-12-13")).toBe("ended");
    expect(promotionStatus(p({ active: false }), "2026-12-13")).toBe("off");
  });
});

describe("pickLive", () => {
  it("orders by priority, then the latest edit", () => {
    const rows = [p({ priority: 1, updatedAt: 1 }), p({ priority: 5, updatedAt: 1 }), p({ priority: 1, updatedAt: 9 }), p({ active: false, priority: 99 })];
    expect(pickLive(rows, "2026-12-13").map((r) => [r.priority, r.updatedAt])).toEqual([[5, 1], [1, 9], [1, 1]]);
  });
});
