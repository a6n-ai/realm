import { emailViaRelay } from "@/lib/runtime/env";
import { runCronJob } from "./run";

/**
 * mode=tick is the Queue consumer (every transactional email) and, with wake=1, the CampaignWake Workflow.
 * mode=block-parity lists the local email blocks Relay does not hold. Otherwise the manual backstop.
 */
export async function runNotificationsCron(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  if (params.get("mode") === "block-parity") {
    // A "clean" answer with Relay off would read as parity; say it was not checked.
    if (!emailViaRelay()) return Response.json({ skipped: "off" });
    // Relay owns the suppression lists on D1, so there is no local copy to compare: the only thing left here is the queue Relay has not answered for yet.
    const { blocksPending } = await import("@/lib/wire/relay-runtime.d1");
    return Response.json({ queued: await blocksPending() });
  }
  if (params.get("mode") !== "tick") {
    const result = await runCronJob("notifications", "schedule");
    return Response.json(result, { status: result.ok ? 200 : 500 });
  }
  const r = await runCronJob("campaign-wake", "schedule");
  if (!r.ok || params.get("wake") === "1") return Response.json(r, { status: r.ok ? 200 : 500 });
  // The Queue consumer reads retryAfterMs at the top level.
  const { retryAfterMs, ...summary } = r.summary;
  return Response.json({ ok: true, retryAfterMs, summary });
}
