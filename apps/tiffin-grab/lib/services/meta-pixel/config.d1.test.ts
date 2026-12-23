import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("tracking configs on D1", () => {
  it("load without a database, and read the saved config once one is bound", async () => {
    const pixel = await import("./config.d1");
    const ga = await import("../google-analytics/config.d1");
    bindDbForTests(h.db);
    expect((await pixel.forSite("tiffingrab").getConfig()).installed).toBe(false);
    expect((await ga.forSite("healthgrab").status()).installed).toBe(false);
  });
});
