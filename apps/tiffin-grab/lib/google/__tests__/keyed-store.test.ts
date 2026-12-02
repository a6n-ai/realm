// @vitest-db
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { app } from "@/db/schema";
import { getIntegrationsConfigFresh, integrationsKeyStore } from "@/lib/payments/integrations-config";

const row = async () => (await db.select({ id: app.id, cfg: app.integrationsConfig }).from(app).limit(1))[0]!;
let original: unknown;

beforeEach(async () => {
  original ??= (await row()).cfg;
  await db.update(app).set({ integrationsConfig: { clover: { installed: true }, google: { installed: false } } as never }).where(eq(app.id, (await row()).id));
});
afterAll(async () => {
  await db.update(app).set({ integrationsConfig: original as never }).where(eq(app.id, (await row()).id));
});

describe("integrationsKeyStore", () => {
  it("writes its own key without overwriting what another plugin saved meanwhile", async () => {
    const store = integrationsKeyStore("google");
    const stale = await store.get();
    // Another plugin saves after this copy was read.
    await db.update(app).set({ integrationsConfig: sql`jsonb_set(${app.integrationsConfig}, '{clover,installed}', 'false')` }).where(eq(app.id, (await row()).id));

    await store.set({ ...stale, google: { installed: true, projectId: "p" } } as never);

    expect(await getIntegrationsConfigFresh()).toMatchObject({ clover: { installed: false }, google: { installed: true, projectId: "p" } });
  });

  it("ignores the other keys it is handed", async () => {
    await integrationsKeyStore("google").set({ clover: { installed: "forged" }, google: { installed: true } } as never);
    expect(await getIntegrationsConfigFresh()).toMatchObject({ clover: { installed: true } });
  });
});
