import { describe, expect, it } from "vitest";
import { dishSearch, menuSearch } from "../schemas";

describe("dish page search", () => {
  it("remembers that the dish was opened from Dishes, and nothing else", () => {
    expect(dishSearch.parse({ from: "dishes" }).from).toBe("dishes");
    expect(dishSearch.parse({ from: "elsewhere" }).from).toBeUndefined();
    expect(dishSearch.parse({})).toEqual({});
    // A bad date in the URL falls back to today.
    expect(dishSearch.parse({ date: "soon" }).date).toBeUndefined();
  });
});

describe("menu page search", () => {
  it("drops an old `weeks`: the calendar shows one week", () => {
    expect(menuSearch.parse({ date: "2026-12-14", weeks: 8 })).toEqual({ date: "2026-12-14" });
    expect(menuSearch.parse({ view: "day" })).toEqual({ view: "day" });
  });
});
