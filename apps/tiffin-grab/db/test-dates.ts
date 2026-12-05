// The next Monday after `from` (UTC). Monday is a delivery day of every plan shape the tests order, so a
// start date that depends on the weekday the suite runs (nextWeekday gives Thursday on a Wednesday, which a
// Mon/Wed/Fri plan refuses) cannot make a test pass or fail by the calendar.
export function nextMondayIso(from: Date = new Date()): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (d.getUTCDay() !== 1);
  return d.toISOString().slice(0, 10);
}

// The e2e customer's plan starts a week after the next Monday, so that Monday's menu (db/seed.sql) is not the one in play
// and no cutoff of the plan's first days has passed, whatever weekday the suite runs on (a Sunday made next Monday's cutoff history).
export function e2ePlanStart(from: Date = new Date()): string {
  const d = new Date(`${nextMondayIso(from)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}
