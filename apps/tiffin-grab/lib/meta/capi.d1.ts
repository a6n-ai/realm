// D1 sibling of capi.ts: the Conversions API send through the site's Settings → Meta Pixel connection, read from D1.
import { createMetaPixel, postMetaEvent, type SendMetaEventArgs } from "@foundry/meta-pixel";
import { runInBackground } from "@foundry/cloud/background";
import { db } from "@/db/d1/client";
import type { Brand } from "@/lib/brand";
import { integrationsConfigReadStore, integrationsConfigStore } from "@/lib/payments/integrations-config.d1";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { integrationsMasterKey } from "@/lib/runtime/env";

// Built per call: the global db resolves from the request's Worker binding, never at module scope.
const pixelFor = (site: Brand) =>
  createMetaPixel({
    store: siteConfigStore(integrationsConfigStore(db), site),
    readStore: siteConfigStore(integrationsConfigReadStore(db), site),
    masterKey: integrationsMasterKey,
  });

/** Fire-and-forget, never throws; no-ops until that site has a pixel ID and readable token saved. Runs through runInBackground so a Worker does not cancel it. */
export function sendMetaEventD1(args: SendMetaEventArgs, site: Brand): void {
  runInBackground(async () => {
    await postMetaEvent(await pixelFor(site).connection(), args);
  }, "meta capi");
}

/** Awaits the Graph POST: Purchase on settle and order_submitted on claim must reach Meta before the isolate ends. */
export async function sendMetaEventAwaitD1(args: SendMetaEventArgs, site: Brand): Promise<void> {
  await postMetaEvent(await pixelFor(site).connection(), args);
}

// The names the callers import from ./capi, so the flip is an import-path change only.
export { sendMetaEventD1 as sendMetaEvent, sendMetaEventAwaitD1 as sendMetaEventAwait };
