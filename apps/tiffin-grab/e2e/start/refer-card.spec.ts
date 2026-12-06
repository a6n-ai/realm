import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";

const START = "http://localhost:8788";
const PNG = "89504e470d0a1a0a";

test.describe("referral card on the TanStack Worker", () => {
  test("draws a PNG for each size and theme, and only for a real code", async ({ playwright }) => {
    const ctx = await playwright.request.newContext({ storageState: { cookies: [], origins: [] } });
    const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
    const [row] = await sql`update users set referral_code = coalesce(referral_code, 'E2ECARD2') where email = 'customer@tiffingrab.ca' returning referral_code as code`.finally(() => sql.end());
    for (const [query, width] of [["", 1080], ["?size=og", 1200], ["?theme=dark", 1080]] as const) {
      const res = await ctx.get(`${START}/api/refer-card/${row!.code}${query}`);
      expect(res.status(), query).toBe(200);
      expect(res.headers()["content-type"]).toBe("image/png");
      const bytes = await res.body();
      expect(bytes.subarray(0, 8).toString("hex")).toBe(PNG);
      expect(bytes.readUInt32BE(16), `${query} width`).toBe(width);
    }
    expect((await ctx.get(`${START}/api/refer-card/ZZZZZZ`)).status()).toBe(404);
    expect((await ctx.post(`${START}/api/refer-card/${row!.code}`)).status()).toBe(405);
    await ctx.dispose();
  });
});
