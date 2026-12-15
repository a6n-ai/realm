import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { parsePaymentConfig, type PaymentConfig } from "@foundry/payments";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { ensurePaymentCatalog, getPaymentConfig, getPaymentConfigFresh, setPaymentConfig } from "../payment-config.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("payment-config.d1", () => {
  it("reads empty defaults before an app row exists, inserts on first save, and updates without caching", async () => {
    const initial = await getPaymentConfig(h.db);
    expect(initial.methods).toEqual([]);

    const cfg: PaymentConfig = parsePaymentConfig({
      methods: [{ id: "etransfer", kind: "manual", label: "e-Transfer", enabled: true, payeeHandle: "pay@example.com", taxes: [] }],
    });
    await setPaymentConfig(h.db, cfg);
    expect((await getPaymentConfigFresh(h.db)).methods.find((m) => m.id === "etransfer")?.enabled).toBe(true);

    const [row] = await h.db.select().from(s.app).limit(1);
    expect(row).toBeTruthy();

    await h.db.update(s.app).set({ currency: "CAD" }).where(eq(s.app.id, row!.id));
    await setPaymentConfig(h.db, parsePaymentConfig({
      methods: [{ id: "cash", kind: "manual", label: "Cash", enabled: true, taxes: [] }],
    }));
    const [after] = await h.db.select().from(s.app).where(eq(s.app.id, row!.id));
    expect(after!.currency).toBe("CAD");
    expect((await getPaymentConfig(h.db)).methods.find((m) => m.id === "cash")?.enabled).toBe(true);
  });

  it("ensurePaymentCatalog migrates manual -> cash and merges installed plugins", async () => {
    const [row] = await h.db.select({ id: s.app.id }).from(s.app).limit(1);
    await h.db.update(s.app).set({
      integrationsConfig: { stripe: { installed: true } } as never,
      paymentConfig: { methods: [{ id: "manual", label: "Manual", enabled: true }] } as never,
    }).where(eq(s.app.id, row!.id));

    const ensured = await ensurePaymentCatalog(h.db);
    expect(ensured.methods.some((m) => m.id === "manual")).toBe(false);
    expect(ensured.methods.find((m) => m.id === "cash")?.enabled).toBe(true);
    expect(ensured.methods.some((m) => m.id === "stripe")).toBe(true);

    const again = await ensurePaymentCatalog(h.db);
    expect(again).toEqual(ensured);
  });
});
