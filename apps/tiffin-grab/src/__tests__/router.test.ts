import { describe, expect, it } from "vitest";
import { parseSearch, stringifySearch } from "../search";

describe("search params stay plain strings, as in Next", () => {
  it("parses numeric-looking values without turning them into numbers", () => {
    expect(parseSearch("?from=0&to=4102444800000&q=a%20b")).toEqual({ from: "0", to: "4102444800000", q: "a b" });
  });
  it("writes them back without JSON quotes", () => {
    expect(stringifySearch({ from: "0", month: "2026-12" })).toBe("?from=0&month=2026-12");
    expect(stringifySearch({})).toBe("");
    expect(stringifySearch({ a: undefined, b: "x" })).toBe("?b=x");
  });
  it("round-trips", () => {
    const search = { from: "1700000000000", sub: "ord_1" };
    expect(parseSearch(stringifySearch(search))).toEqual(search);
  });
});
