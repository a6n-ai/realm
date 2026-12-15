/** What a paid order of this total earns: the integer formula `coinSync` writes in SQL, so the screens say what the ledger will. */
export function coinsEarnedOn(totalFils: number, earnBps: number, valueFils: number): number {
  if (!(earnBps > 0) || !(valueFils > 0) || !(totalFils > 0)) return 0;
  return Math.floor((totalFils * earnBps) / (10000 * valueFils));
}
