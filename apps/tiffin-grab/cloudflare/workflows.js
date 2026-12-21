import { WorkflowEntrypoint } from "cloudflare:workers";
import { COMPLETE_PLANS_HOUR_UTC, RENEWAL_REMINDERS_HOUR_UTC, createWake, nextDailyAt } from "./wake.js";

// These jobs need the app's DB and runtime, so a Workflow only sleeps and re-enters over the service binding.
async function postSelf(env, path) {
  const res = await env.WORKER_SELF_REFERENCE.fetch(`https://internal${path}`, {
    method: "POST",
    headers: { authorization: "Bearer " + env.CRON_SECRET },
  });
  if (!res.ok) throw new Error(`${path} failed ${res.status}`);
}

const RETRY = { retries: { limit: 5, delay: "30 seconds", backoff: "exponential" } };
const FALLBACK_MS = 15 * 60_000;

// The route books the next wake on success; after the retries fail, book a fallback so the chain never dies.
async function sleepThenPost(event, step, env, path, binding, prefix) {
  await step.sleepUntil("wait", new Date(event.payload.at));
  try {
    await step.do("run", RETRY, () => postSelf(env, path));
  } catch (err) {
    console.error(`${prefix} wake failed after retries`, err);
    await step.do("fallback", () => createWake(env[binding], prefix, Date.now() + FALLBACK_MS));
  }
}

export class CampaignWake extends WorkflowEntrypoint {
  run(event, step) {
    return sleepThenPost(event, step, this.env, "/api/cron/notifications?mode=tick&wake=1", "CAMPAIGN_WAKE", "wake");
  }
}

export class MealFillWake extends WorkflowEntrypoint {
  run(event, step) {
    return sleepThenPost(event, step, this.env, "/api/cron/meal-fill", "MEAL_FILL_WAKE", "meal");
  }
}
export class SiteRefreshWake extends WorkflowEntrypoint {
  run(event, step) {
    return sleepThenPost(event, step, this.env, "/api/cron/public-site", "SITE_REFRESH_WAKE", "site");
  }
}

// A daily pass: the retries cover a failed run, and the next day is booked either way, so the chain only ever ends if the
// Worker is not deployed. The routes are idempotent and windowed, so a late or repeated run costs a delay, never a duplicate.
async function dailyPass(event, step, env, path, binding, prefix, hourUtc) {
  await step.sleepUntil("wait", new Date(event.payload.at));
  try {
    await step.do("run", RETRY, () => postSelf(env, path));
  } catch (err) {
    console.error(`${prefix} daily pass failed after retries`, err);
  }
  await step.do("next", () => createWake(env[binding], prefix, nextDailyAt(hourUtc, event.payload.at + 60_000)));
}

export class CompletePlansWake extends WorkflowEntrypoint {
  run(event, step) {
    return dailyPass(event, step, this.env, "/api/cron/complete-plans", "COMPLETE_PLANS_WAKE", "plans", COMPLETE_PLANS_HOUR_UTC);
  }
}

export class RenewalRemindersWake extends WorkflowEntrypoint {
  run(event, step) {
    return dailyPass(event, step, this.env, "/api/cron/renewal-reminders", "RENEWAL_REMINDERS_WAKE", "renewals", RENEWAL_REMINDERS_HOUR_UTC);
  }
}
