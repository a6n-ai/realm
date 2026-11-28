"use server";

import { getSession } from "@/lib/auth/session";
import { requestHasAnalyticsConsent } from "@/lib/consent.server";
import { sendMetaEvent } from "./capi";
import { parseSite } from "@/lib/brand";
import { liveMetaRequestContext } from "./request-context";
import type { MetaCustomData, MetaEventName } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Standard Meta events we accept from the browser, plus AddPaymentInfo (not yet on the Foundry union). */
type ClientMetaEvent = MetaEventName | "AddPaymentInfo";

const ALLOWED: ReadonlySet<ClientMetaEvent> = new Set([
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "AddPaymentInfo",
  "Contact",
  "FindLocation",
]);

export type MetaClientEventInput = {
  eventName: ClientMetaEvent;
  eventId: string;
  eventSourceUrl?: string | null;
  /** The page's `data-site`; unknown values fall back to the main site. */
  site?: string | null;
  customData?: MetaCustomData;
  /** Raw postal for FindLocation zp hashing — never trust other user_data from the client. */
  postalCode?: string | null;
};

export async function sendMetaClientEvent(input: MetaClientEventInput): Promise<{ ok: true }> {
  if (!ALLOWED.has(input.eventName)) return { ok: true };
  if (!(await requestHasAnalyticsConsent())) return { ok: true };
  const eventId = input.eventId?.trim() ?? "";
  if (!UUID_RE.test(eventId)) return { ok: true };

  const ctx = await liveMetaRequestContext({ eventSourceUrl: input.eventSourceUrl });
  const session = await getSession();
  const user = session?.user;

  sendMetaEvent({
    // AddPaymentInfo is a standard Pixel event; Foundry's MetaEventName union lags it.
    eventName: input.eventName as MetaEventName,
    eventId,
    eventSourceUrl: ctx.eventSourceUrl ?? input.eventSourceUrl,
    userData: {
      email: user?.email,
      // The Pixel was inited with this cookie, not the account id. A different
      // external_id on the server would miss Meta's fallback dedupe key.
      externalId: ctx.externalId,
      postalCode: input.postalCode,
      country: "ca",
      clientIpAddress: ctx.clientIpAddress,
      clientUserAgent: ctx.clientUserAgent,
      fbp: ctx.fbp,
      fbc: ctx.fbc,
    },
    customData: input.customData,
  }, parseSite(input.site));
  return { ok: true };
}
