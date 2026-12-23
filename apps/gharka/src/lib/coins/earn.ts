import { vatInside } from "../vat";

/**
 * What a paid order of this total earns: the integer formula `coinSync` writes in SQL, so the screens say what the ledger will.
 * Totals include VAT, and coins are earned on the amount before it (`vatBps` is the order's own rate).
 */
export function coinsEarnedOn(totalFils: number, earnBps: number, valueFils: number, vatBps = 0): number {
  if (!(earnBps > 0) || !(valueFils > 0) || !(totalFils > 0)) return 0;
  const base = totalFils - (vatBps > 0 ? vatInside(totalFils, vatBps) : 0);
  return Math.floor((base * earnBps) / (10000 * valueFils));
}
