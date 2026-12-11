import { describe, expect, it } from "vitest";
import { campaignFilter } from "./campaign-list";

describe("campaignFilter", () => {
  it("passes a search and a known status", () => {
    expect(campaignFilter({ q: "  health   launch ", status: "sent" })).toEqual({ q: "health launch", status: "sent" });
  });

  it("drops a blank search and an unknown status", () => {
    expect(campaignFilter({ q: "   ", status: "completed" })).toEqual({});
    expect(campaignFilter({})).toEqual({});
  });

  it("caps the search at 100 characters, the most Relay takes", () => {
    expect(campaignFilter({ q: "a".repeat(150) }).q).toHaveLength(100);
  });
});
