// What payment-stripe.d1 needs from services that are not ported yet. Each one takes the D1 handle, never a transaction.
// They are replaced by the real D1 versions as those services move; until then production wiring must not import this file.
import type { Db } from "@/db/d1/client";
import type { VerifyDeps } from "./verify.d1";
import type { AddonDeps } from "@/lib/orders/addon-settle.d1";

export type StaffNotice = {
  organizationId: string | null;
  title: string;
  body: string;
  href: string;
  dedupeKey: string;
};

export type OrderNotice = {
  event: "refund_issued";
  title: string;
  body: string;
  href: string;
  dedupeKey: string;
  vars: (o: { code: string; customerName: string }) => Record<string, unknown>;
};

export type RefundSideEffects = {
  /** Staff alert, fanned out per member of the record's client (Relay-backed once the old engine goes). */
  staffNotice(db: Db, input: StaffNotice): Promise<void>;
  /** Customer notice for an order (refund issued). */
  orderNotice(db: Db, orderId: string, input: OrderNotice): Promise<void>;
  /** The coin, coupon and referral reversals that follow a full refund of a plan payment, as statements for the refund's own batch. */
  reverseRewards(db: Db, i: { orderId: string; userId: string | null; paymentId: string; addon: boolean }): Promise<{ sql: string; params: unknown[] }[]>;
};

/** A factory is built per call: the production wiring reads the request's db, so it cannot be built when the module loads. */
type Provided<T> = T | (() => T);
const resolve = <T extends object>(x: Provided<T>): T => (typeof x === "function" ? (x as () => T)() : x);

let impl: Provided<RefundSideEffects> | null = null;
export function provideSideEffects(x: Provided<RefundSideEffects> | null): void {
  impl = x;
}
export function sideEffects(): RefundSideEffects {
  if (!impl) throw new Error("payment-stripe.d1: side effects are not wired (services not ported yet)");
  return resolve(impl);
}

/** What settling a card capture needs from services not on D1 yet: the order start, coupon/award config, notices (verify) and the add-on decision, refund and flag. */
export type SettleDeps = { verify: VerifyDeps; addon: AddonDeps };

let settle: Provided<SettleDeps> | null = null;
export function provideSettleDeps(x: Provided<SettleDeps> | null): void {
  settle = x;
}
export function settleDeps(): SettleDeps {
  if (!settle) throw new Error("payment-stripe.d1: settle deps are not wired (services not ported yet)");
  return resolve(settle);
}
