import { sendMetaEvent } from "@/lib/meta/capi";
import { forSite as gaForSite } from "@/lib/services/google-analytics/config";
import { trackingWith } from "./tracking-core";

export { gaEventFor, requestBrowser, type BrowserSignals, type ConversionInput } from "./tracking-core";

export const trackConversion = trackingWith({ sendMetaEvent, gaConnection: (site) => gaForSite(site).connection() });
