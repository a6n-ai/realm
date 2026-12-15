import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import {
  getIntegrationsConfig,
  getIntegrationsConfigFresh,
  installedPlugins,
  integrationsConfigStore,
  integrationsKeyStore,
  isInstalled,
  setIntegrationsConfig,
  touchStripeLastEventAt,
  whenInstalled,
} from "../integrations-config.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("integrations-config.d1", () => {
  it("throws on integrationsKeyStore before an app row exists, then supports whole and per-key writes with actor", async () => {
    const empty = await getIntegrationsConfig(h.db);
    expect(await installedPlugins(h.db)).toEqual([]);
    expect(await isInstalled(h.db, "clover")).toBe(false);
    expect(await whenInstalled(h.db, "clover", async () => "ran", "off")).toBe("off");
    expect(empty).toBeTruthy();

    await expect(integrationsKeyStore(h.db, "google").set({ google: { installed: true } } as never)).rejects.toThrow(
      "No app settings row to save the integration into",
    );

    const [actor] = await h.db
      .insert(s.users)
      .values({ email: `cfg_staff_${Date.now()}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never)
      .returning();

    // First setIntegrationsConfig inserts app row with actor stamped
    await setIntegrationsConfig(h.db, { clover: { installed: true } } as never, actor!.id);
    expect(await isInstalled(h.db, "clover")).toBe(true);
    expect(await installedPlugins(h.db)).toContain("clover");
    expect(await whenInstalled(h.db, "clover", async () => "ran", "off")).toBe("ran");

    const [row1] = await h.db.select().from(s.app).limit(1);
    expect(row1!.createdBy).toBe(actor!.id);
    expect(row1!.updatedBy).toBe(actor!.id);

    // touchStripeLastEventAt does nothing until stripe is an object
    await touchStripeLastEventAt(h.db, 12345, actor!.id);
    expect(((await getIntegrationsConfigFresh(h.db)) as Record<string, unknown>).stripe).toBeUndefined();

    // integrationsKeyStore updates only its own key without clobbering clover
    const stripeStore = integrationsKeyStore(h.db, "stripe", actor!.id);
    await stripeStore.set({ stripe: { installed: true, mode: "test" } } as never);
    await touchStripeLastEventAt(h.db, 99999, actor!.id);

    const cfg = (await integrationsConfigStore(h.db, actor!.id).get()) as Record<string, Record<string, unknown>>;
    expect(cfg.clover?.installed).toBe(true);
    expect(cfg.stripe?.installed).toBe(true);
    expect(cfg.stripe?.lastEventAt).toBe(99999);

    const [row2] = await h.db.select().from(s.app).where(eq(s.app.id, row1!.id));
    expect(row2!.updatedBy).toBe(actor!.id);
  });
});
