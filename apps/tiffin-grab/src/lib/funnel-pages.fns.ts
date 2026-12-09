import { createServerFn } from "@tanstack/react-start";
import { cookies, headers } from "@/lib/web/headers";
import { notFound, redirect } from "@/lib/web/navigation";
import { z } from "zod";
import { activatePageData } from "@/lib/account/activate.page-data";
import { customerFunnelUserId } from "@/lib/account/funnel-entry";
import { funnelShellData } from "@/lib/account/funnel-shell.page-data";
import { getSession } from "@/lib/auth/session";
import { checkoutPageData } from "@/lib/checkout/checkout.page-data";
import { MODE_COOKIE, parseMode, setModeCookie } from "@/lib/mode/cookie";
import { unsubscribePageData } from "@/lib/notifications/unsubscribe.page-data";
import { parseReferralCode, REFERRAL_COOKIE, setReferralCookie } from "@/lib/referrals/cookie";
import { publicOrigin } from "@/lib/routing/apex";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { newOrderHref } from "@/lib/wizard/selections";
import { quoteModeHref, referralShare, subscribePageData, subscribeText } from "@/lib/wizard/subscribe.page-data";
import { publicAccess } from "./guarded";

const search = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadFunnelShell = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ route: z.string(), mode: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    publicAccess("currency, timezone and the visitor's own template");
    return funnelShellData({ host: (await headers()).get("host"), cookies: await cookies(), ...data });
  });

export const loadSubscribe = createServerFn({ method: "GET" })
  .validator(search)
  .handler(async ({ data }) => {
    publicAccess("the signed-out builder; a signed-in visitor is sent to their own order page");
    const jar = await cookies();
    const orgId = await resolveRequestOrg();
    const moded = await quoteModeHref(data, orgId, jar.get(MODE_COOKIE)?.value);
    if (moded) redirect(moded);
    if ((await customerFunnelUserId()) != null) redirect(newOrderHref(data));
    const request = { orgId, modeCookie: jar.get(MODE_COOKIE)?.value, refCookie: jar.get(REFERRAL_COOKIE)?.value };
    // The front door writes these from the page's address; a navigation inside the app never shows it that address.
    const mode = parseMode(data.mode);
    if (mode) setModeCookie(jar, mode, ((await headers()).get("host") ?? "").split(":")[0]!);
    const ref = parseReferralCode(data.ref);
    if (ref) setReferralCookie(jar, ref);
    const [page, share] = await Promise.all([subscribePageData(data, request), referralShare(data.ref)]);
    return { page, share, text: subscribeText(data, request.modeCookie), origin: publicOrigin() };
  });

export const loadCheckout = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a signed-out visitor is sent to the builder; the rest is read for the session user alone");
  return checkoutPageData();
});

export const loadActivate = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ id: z.string() }).parse(raw))
  .handler(async ({ data }) => {
    publicAccess("the page's own gate: a session, then an order that is the caller's or in their staff scope");
    const session = await getSession();
    if (!session?.user) redirect(`/login?callbackUrl=${encodeURIComponent(`/activate/${data.id}`)}`);
    return (await activatePageData(data.id, session)) ?? notFound();
  });

// POST: opening the link writes the opt-out.
export const applyUnsubscribeLink = createServerFn({ method: "POST" })
  .validator(search)
  .handler(async ({ data }) => {
    publicAccess("only a signed link changes anything, and the answer names only that link's own address");
    return unsubscribePageData(data);
  });
