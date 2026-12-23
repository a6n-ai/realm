import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { campaignBrand } from "../campaign-brand.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
});

afterAll(async () => {
  await h.close();
});

describe("campaign-brand.d1", () => {
  it("returns null locally without network calls since D1 has no campaign table", async () => {
    expect(await campaignBrand(h.db, "cmp_123")).toBeNull();
  });
});
