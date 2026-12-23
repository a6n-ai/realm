import { describe, expect, it } from "vitest";
import { syncProgress } from "../merchant/sync-progress";

const at = (text: string) => ({ at: 1, text });

describe("syncProgress", () => {
  it("reads how far through the products the sync is from its latest line", () => {
    expect(syncProgress([at("Checking the Google data source"), at("Sent A (1/4)"), at("Sent B (2/4)")])).toEqual({ done: 2, total: 4 });
  });

  it("counts a refused product as done too: the sync has moved past it", () => {
    expect(syncProgress([at("Failed A: refused")])).toBeNull();
    expect(syncProgress([at("Sent A (1/2)"), at("Failed B (2/2): refused")])).toEqual({ done: 2, total: 2 });
  });

  it("is null before the first product, and for a log with no counts", () => {
    expect(syncProgress([])).toBeNull();
    expect(syncProgress([at("Checking the Google data source"), at("17 meal sizes on sale")])).toBeNull();
  });

  it("is complete once the sync says it is done", () => {
    expect(syncProgress([at("Sent A (3/3)"), at("Done: 3 sent, 0 removed")])).toEqual({ done: 3, total: 3 });
  });
});
