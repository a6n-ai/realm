import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TaxQuote } from "@foundry/payments/stripe";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { taxDepsD1, type TaxRuntime } from "../tax-deps.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const NOW = Date.UTC(2029, 11, 1);
const quote = (expiresAt: number | null = NOW + 3600_000): TaxQuote => ({ calculationId: "taxcalc_1", expiresAt, lines: [{ label: "GST", ratePct: 5, amountCents: 50 }], totalCents: 50 } as never);
const on: TaxRuntime = { stripe: {} as never, cfg: { tax: { enabled: true, taxCode: "txcd_1" } } };
const addr = { line1: "1 Main", city: "Calgary", postalCode: "T2T 2T2", province: "AB" };
const input = { taxableCents: 1000, reference: "pay_1", address: addr } as { taxableCents: number; reference: string; address: typeof addr };

describe("taxDepsD1", () => {
  it("province lines come from the app row, empty before it exists", async () => {
    const deps = taxDepsD1(h.db, { runtime: async () => null });
    expect(await deps.provinceTaxes()).toEqual({});
    await h.db.insert(s.app).values({ currency: "CAD", provinceTaxes: { AB: [{ name: "GST", ratePct: 5 }] } } as never);
    expect(await deps.provinceTaxes()).toEqual({ AB: [{ name: "GST", ratePct: 5 }] });
  });

  it("no quote when Stripe is unusable, tax is off, or the base or address is missing; the calculator is never called", async () => {
    let calls = 0;
    const calculate = (async () => { calls++; return quote(); }) as never;
    for (const runtime of [async () => null, async () => ({ ...on, cfg: { tax: { enabled: false, taxCode: "x" } } }), async () => ({ ...on, cfg: { tax: { enabled: true, taxCode: null } } })]) {
      expect(await taxDepsD1(h.db, { runtime, calculate }).stripeTax(input, {})).toBeNull();
    }
    const deps = taxDepsD1(h.db, { runtime: async () => on, calculate });
    expect(await deps.stripeTax({ ...input, taxableCents: 0 }, {})).toBeNull();
    expect(await deps.stripeTax({ ...input, address: { ...addr, line1: "" } }, {})).toBeNull();
    expect(calls).toBe(0);
  });

  it("asks Stripe in the app currency, caches only on request and only while the quote has time left, and a Stripe failure is a null quote", async () => {
    const seen: unknown[] = [];
    const calculate = (async (_s: unknown, a: unknown) => { seen.push(a); return quote(); }) as never;
    const store = new Map<string, TaxQuote>();
    const cache = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, q: TaxQuote) => void store.set(k, q) };
    const deps = taxDepsD1(h.db, { runtime: async () => on, calculate, cache, now: () => NOW });
    expect((await deps.stripeTax(input, { cache: true }))!.calculationId).toBe("taxcalc_1");
    expect(seen[0]).toMatchObject({ amountCents: 1000, currency: "CAD", taxCode: "txcd_1", reference: "pay_1" });
    await deps.stripeTax(input, { cache: true });
    expect(seen).toHaveLength(1); // second one from the cache
    await deps.stripeTax(input, {});
    expect(seen).toHaveLength(2); // not asking for the cache: fresh calculation
    store.set([...store.keys()][0]!, quote(NOW + 60_000)); // under five minutes left
    await deps.stripeTax(input, { cache: true });
    expect(seen).toHaveLength(3);
    const failing = taxDepsD1(h.db, { runtime: async () => on, calculate: (async () => { throw new Error("stripe down"); }) as never });
    expect(await failing.stripeTax(input, {})).toBeNull();
  });
});
