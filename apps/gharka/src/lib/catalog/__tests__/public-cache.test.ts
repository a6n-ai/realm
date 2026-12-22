import { describe, expect, it } from "vitest";
import { cachedForOrg, evictPublicCatalogue } from "../public-cache";

describe("public catalogue cache", () => {
  it("loads once per kitchen until a write evicts it", async () => {
    await evictPublicCatalogue();
    let loads = 0;
    const load = async () => ({ n: ++loads });
    expect(await cachedForOrg("org_a", load)).toEqual({ n: 1 });
    expect(await cachedForOrg("org_a", load)).toEqual({ n: 1 });
    expect(await cachedForOrg("org_b", load)).toEqual({ n: 2 });
    await evictPublicCatalogue();
    expect(await cachedForOrg("org_a", load)).toEqual({ n: 3 });
  });
});
