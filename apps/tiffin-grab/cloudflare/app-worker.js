// What both Workers do besides serving pages: the Queue consumer, the Workflows that wake campaign sends and page
// refreshes (no cron), the OptimoRoute poller, Relay's audience entrypoint and the scanner denylist. cloudflare/worker.js
// (Next) and src/server.ts (TanStack) both take them from here.
import { WorkerEntrypoint } from "cloudflare:workers";
import { bootOnce } from "./bootstrap.js";
import { consume } from "./queue-consumer.js";
import probePath from "../lib/routing/probe-path.json";

export { CampaignWake, CompletePlansWake, MealFillWake, RenewalRemindersWake, SiteRefreshWake } from "./workflows.js";

const POLL_MS = 30_000;

// The notification tick runs in the app (it needs the DB and the app runtime), so the
// Worker only re-enters itself over the service binding.
async function tick(env) {
  const res = await env.WORKER_SELF_REFERENCE.fetch("https://internal/api/cron/notifications?mode=tick", {
    method: "POST",
    headers: { authorization: "Bearer " + env.CRON_SECRET },
  });
  if (!res.ok) {
    console.error("notifications tick failed", res.status, await res.text().catch(() => ""));
    return { ok: false, retryAfterMs: 0 };
  }
  const body = await res.json().catch(() => ({}));
  return { ok: true, retryAfterMs: body.retryAfterMs ?? null };
}

async function armPoller(env) {
  if (env.OPTIMO_EVENTS !== "on") return;
  await env.OPTIMO_POLLER.getByName("events").arm();
}

export class OptimoPoller {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  // RPC, called from the isolate bootstrap: keeps the alarm chain alive if it ever broke.
  async arm() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + POLL_MS);
  }

  async alarm() {
    // Re-arm first so a slow or failed poll never ends the chain; stop when the var is off.
    if (this.env.OPTIMO_EVENTS !== "on") return;
    await this.ctx.storage.setAlarm(Date.now() + POLL_MS);
    try {
      const res = await this.env.WORKER_SELF_REFERENCE.fetch("https://internal/api/cron/optimo-events", {
        method: "POST",
        headers: { authorization: "Bearer " + this.env.CRON_SECRET },
      });
      if (!res.ok) console.error("optimo-events poll failed", res.status);
    } catch (err) {
      console.error("optimo-events poll threw", err);
    }
  }
}

// Relay pulls campaign audiences through this entrypoint (binding AUDIENCE_BINDINGS = TIFFIN_AUDIENCE).
export class RelayAudience extends WorkerEntrypoint {
  async resolveAudience(request) {
    const res = await this.env.WORKER_SELF_REFERENCE.fetch("https://internal/api/relay/audience", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + this.env.CRON_SECRET },
      body: JSON.stringify(request),
    });
    if (!res.ok) throw new Error("audience unavailable " + res.status);
    return res.json();
  }
}

export async function queue(batch, env) {
  await consume(batch, () => tick(env));
}

// Same scanner denylist as the front doors (one JSON source) — belt for hosts that skip the proxy matcher.
const PROBE = new RegExp(probePath.source, probePath.flags);

// Immutable static extensions — Assets-first usually never reaches the isolate; if one does, skip wake bootstrap.
const STATIC_EXT = /\.(?:js|css|map|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|webm|txt|xml)$/i;

/** Runs before the app on every request: a Response ends it, nothing lets the app answer. */
export function beforeApp(request, env, ctx) {
  const path = new URL(request.url).pathname;
  // Scanners first: never boot wakes / the app for these (still billed only if the isolate is cold).
  if (PROBE.test(path)) return new Response(null, { status: 404 });
  // A Worker without the workflow binding has no chains to start, and a 0% preview version must not start the live ones.
  if (!STATIC_EXT.test(path) && env.CAMPAIGN_WAKE && !env.PREVIEW_VERSION) bootOnce(env, ctx, armPoller);
  return undefined;
}
