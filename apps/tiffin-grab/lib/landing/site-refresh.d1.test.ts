import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { publicSiteState } from "@/lib/landing/site-state";
import { computeSiteNextAtD1, loadWindowEdgesD1 } from "./site-boundaries.d1";
import { runSiteRefreshD1 } from "./site-refresh.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const TZ = "America/Toronto";
const base = { name: "zz-edge", kind: "percentage" } as const;

describe("public site refresh on D1", () => {
  it("keeps public coupon and promo edges in range, drops staff, hidden, inactive and old ones", async () => {
    const now = Date.parse("2026-11-09T15:00:00Z");
    const recent = now - 3600_000;
    const old = now - 10 * 24 * 3600_000;
    await h.db.insert(s.coupons).values([
      { ...base, code: "ZZEDGE-PUBLIC", expiresAt: recent },
      { ...base, code: "ZZEDGE-REP", kind: "rep_code" as const, expiresAt: recent + 1 },
      { ...base, code: "ZZEDGE-HIDDEN", visible: false, expiresAt: recent + 2 },
      { ...base, code: "ZZEDGE-OFF", active: false, expiresAt: recent + 3 },
      { ...base, code: "ZZEDGE-OLD", expiresAt: old },
    ] as never);
    await h.db.insert(s.promotions).values({ title: "zz-edge-promo", endsAt: recent + 4 } as never);
    const edges = await loadWindowEdgesD1(h.db, now, TZ);
    expect(edges).toContain(recent);
    expect(edges).toContain(recent + 4);
    for (const n of [1, 2, 3]) expect(edges).not.toContain(recent + n);
    expect(edges).not.toContain(old);
  });

  it("wakes at the next future edge, and revalidates once per boundary", async () => {
    const future = Date.now() + 3600_000;
    await h.db.insert(s.promotions).values({ title: "zz-edge-future", startsAt: future } as never);
    const next = await computeSiteNextAtD1(h.db, Date.now(), TZ, {});
    expect(next).toBeLessThanOrEqual(future);
    await publicSiteState.evictAll();
    expect((await runSiteRefreshD1(h.db)).revalidated).toBe(true);
    expect((await runSiteRefreshD1(h.db)).revalidated).toBe(false);
  });
});
