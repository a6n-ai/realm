import { COMPLETE_PLANS_HOUR_UTC, RENEWAL_REMINDERS_HOUR_UTC, createWake, nextDailyAt } from "./wake.js";

let booted = false;
const TTL_S = 30 * 24 * 3600;

// No cron: the first request after each deployment (re)starts the self-scheduling chains. Gated by the deployment id in KV,
// not per isolate; a KV read failure skips it, since started chains sustain themselves.
export function bootOnce(env, ctx, armPoller) {
  if (booted) return;
  booted = true;
  const guard = (p) => p.catch((err) => console.error("bootstrap task threw", err));
  ctx.waitUntil(
    guard(
      (async () => {
        const key = `wake-bootstrap:${env.CF_VERSION_METADATA?.id ?? "unknown"}`;
        let seen;
        try {
          seen = await env.CACHE.get(key);
        } catch (err) {
          console.error("bootstrap marker read failed; skipping", err);
          return;
        }
        if (seen != null) return;
        await env.CACHE.put(key, "1", { expirationTtl: TTL_S });
        const now = Date.now();
        await Promise.all([
          guard(createWake(env.SITE_REFRESH_WAKE, "site", now + 3600_000)),
          guard(createWake(env.CAMPAIGN_WAKE, "wake", now + 60_000)),
          guard(createWake(env.MEAL_FILL_WAKE, "meal", now + 5 * 60_000)),
          // Off where DAILY_WAKES is "off" (staging runs the same build without mail or Stripe keys).
          env.DAILY_WAKES === "off" ? undefined : guard(createWake(env.COMPLETE_PLANS_WAKE, "plans", nextDailyAt(COMPLETE_PLANS_HOUR_UTC, now))),
          env.DAILY_WAKES === "off" ? undefined : guard(createWake(env.RENEWAL_REMINDERS_WAKE, "renewals", nextDailyAt(RENEWAL_REMINDERS_HOUR_UTC, now))),
          guard(Promise.resolve().then(() => armPoller(env))),
        ]);
      })(),
    ),
  );
}

export const resetBootForTest = () => {
  booted = false;
};
