import { describe, expect, it } from "vitest";
import { parseUtm, serializeUtm, utmFromSearch } from "../utm";

describe("utm cookie", () => {
  it("reads the five utm_* keys and ignores the rest", () => {
    expect(utmFromSearch("?utm_source=fb&utm_medium=cpc&utm_campaign=spring&utm_content=a1&utm_term=lunch&fbclid=x")).toEqual({
      source: "fb", medium: "cpc", campaign: "spring", content: "a1", term: "lunch",
    });
    expect(utmFromSearch("?fbclid=x")).toBeNull();
  });
  it("round-trips, including a percent sign and caps long values", () => {
    const u = utmFromSearch(new URLSearchParams({ utm_campaign: "50%off", utm_source: "x".repeat(500) }))!;
    expect(u.source).toHaveLength(100);
    expect(parseUtm(serializeUtm(u))).toEqual(u);
    expect(parseUtm(encodeURIComponent(serializeUtm(u)))).toEqual(u);
  });
  it("rejects junk", () => {
    expect(parseUtm("not json")).toBeNull();
    expect(parseUtm(serializeUtm({}))).toBeNull();
    expect(parseUtm(null)).toBeNull();
  });
});
