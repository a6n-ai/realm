import { describe, expect, it } from "vitest";
import { dishSearch } from "../schemas";

describe("dish page search", () => {
  it("remembers that the dish was opened from Dishes, and nothing else", () => {
    expect(dishSearch.parse({ from: "dishes" }).from).toBe("dishes");
    expect(dishSearch.parse({ from: "elsewhere" }).from).toBeUndefined();
    expect(dishSearch.parse({})).toEqual({ day: 1, tier: "M" });
  });
});
