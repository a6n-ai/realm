import { createMetaPixel } from "@foundry/meta-pixel";
import { integrationsMasterKey } from "@/lib/runtime/env";
import { metaPixelPlugin as plugin } from "@foundry/meta-pixel/server";
import { integrationsConfigReadStore, integrationsConfigStore } from "@/lib/payments/integrations-config.d1";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import type { Brand } from "@/lib/brand";
import { db } from "@/db/d1/client";

const make = (site: Brand) =>
  createMetaPixel({
    store: siteConfigStore(integrationsConfigStore(db), site),
    readStore: siteConfigStore(integrationsConfigReadStore(db), site),
    masterKey: integrationsMasterKey,
  });

// This app's Meta Pixel: @foundry/meta-pixel bound to tiffin-grab's integrations blob and master key.
export const metaPixel = make("tiffingrab");
const healthPixel = make("healthgrab");

/** The Pixel instance for a site. A site with no IDs sends nothing; it never borrows the other site's. */
export const forSite = (site: Brand) => (site === "healthgrab" ? healthPixel : metaPixel);

export const metaPixelPlugin = () => plugin(metaPixel);
export const getMetaPixelConfig = metaPixel.getConfig;
export const updateMetaPixelConfig = metaPixel.update;
export const getMetaPixelStatus = metaPixel.status;
