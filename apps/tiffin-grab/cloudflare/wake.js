// No imports, so the Worker entry and the app share it. Deterministic Workflow ids make a repeat schedule a no-op.
export const wakeId = (prefix, at) => `${prefix}-${Math.ceil(at / 60_000) * 60_000}`;

const ALREADY_EXISTS = /already.{0,10}exist|instance\.already_exists/i;

/** Never throws: a lost wake is repaired by the next tick / the bootstrap on a later deploy. */
export async function createWake(workflow, prefix, at) {
  try {
    await workflow.create({ id: wakeId(prefix, at), params: { at } });
  } catch (err) {
    if (!ALREADY_EXISTS.test(String(err?.message ?? err))) console.error(`${prefix} wake create failed`, err);
  }
}

const DAY_MS = 86_400_000;

/** 02:00 UTC (22:00 Toronto in summer): closes the plans that are over. */
export const COMPLETE_PLANS_HOUR_UTC = 2;
/** 13:00 UTC (09:00 Toronto in summer): the morning renewal reminders, so the email lands in the day. */
export const RENEWAL_REMINDERS_HOUR_UTC = 13;

/** The next `hourUtc`:00 UTC strictly after `after` (epoch ms). */
export function nextDailyAt(hourUtc, after) {
  const d = new Date(after);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.getTime() > after ? d.getTime() : d.getTime() + DAY_MS;
}
