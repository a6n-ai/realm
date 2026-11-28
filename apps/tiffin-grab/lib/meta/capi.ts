import { postMetaEvent, type SendMetaEventArgs } from "@foundry/meta-pixel";
import { runInBackground } from "@foundry/cloud/background";
import { forSite } from "@/lib/services/meta-pixel/config";
import type { Brand } from "@/lib/brand";

/**
 * Fire-and-forget Conversions API send through the site's Settings → Meta Pixel connection. Never throws;
 * no-ops until that site has a pixel ID and readable token saved (it never borrows the other site's). Workers cancel an un-awaited promise when
 * the response ends, so it runs through runInBackground (waitUntil there, detached on Node).
 */
export function sendMetaEvent(args: SendMetaEventArgs, site: Brand): void {
  runInBackground(async () => {
    await postMetaEvent(await forSite(site).connection(), args);
  }, "meta capi");
}

/**
 * Same as sendMetaEvent but awaits the Graph POST. Use for Purchase on settle and
 * order_submitted on claim so Workers cannot end the isolate before Meta receives the event.
 */
export async function sendMetaEventAwait(args: SendMetaEventArgs, site: Brand): Promise<void> {
  await postMetaEvent(await forSite(site).connection(), args);
}
