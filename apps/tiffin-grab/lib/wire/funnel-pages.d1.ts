import { db } from "@/db/d1/client";
import { activatePageDataD1 } from "@/lib/account/activate.page-data.d1";
import { customerFunnelUserIdD1 } from "@/lib/account/funnel-entry.d1";
import { funnelShellDataD1 } from "@/lib/account/funnel-shell.page-data.d1";
import { checkoutPageDataD1 } from "@/lib/checkout/checkout.page-data.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { unsubscribePageDataD1 } from "@/lib/notifications/unsubscribe.page-data.d1";
import { subscribeD1, subscribeText } from "@/lib/wizard/subscribe.page-data.d1";
/** Funnel page-data with the same names and arguments as the Postgres page-data files, bound to the Worker's D1 database. */
const subscribe = () => subscribeD1(db);
export const activatePageData = (deploymentId: string, session: Parameters<typeof activatePageDataD1>[2]) => activatePageDataD1(db, deploymentId, session);
export const customerFunnelUserId = customerFunnelUserIdD1;
export const funnelShellData = (req: Parameters<typeof funnelShellDataD1>[1]) => funnelShellDataD1(db, req);
export const checkoutPageData = async () => checkoutPageDataD1(await resolveRequestOrg());
export const unsubscribePageData = (params: Parameters<typeof unsubscribePageDataD1>[1]) => unsubscribePageDataD1(db, params);
export const quoteModeHref: ReturnType<typeof subscribeD1>["quoteModeHref"] = (...a) => subscribe().quoteModeHref(...a);
export const subscribePageData: ReturnType<typeof subscribeD1>["subscribePageData"] = (...a) => subscribe().subscribePageData(...a);
export const referralShare: ReturnType<typeof subscribeD1>["referralShare"] = (...a) => subscribe().referralShare(...a);
export { subscribeText };
