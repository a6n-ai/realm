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
