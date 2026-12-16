import { sendMetaEventD1 } from "@/lib/meta/capi.d1";
import { forSite as gaForSite } from "@/lib/services/google-analytics/config.d1";
import { trackingWith } from "./tracking-core";

export { gaEventFor, requestBrowser, type BrowserSignals, type ConversionInput } from "./tracking-core";

export const trackConversion = trackingWith({ sendMetaEvent: sendMetaEventD1, gaConnection: (site) => gaForSite(site).connection() });
