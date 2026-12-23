import { createServerFn } from "@tanstack/react-start";
import { db } from "@/db/d1/client";
import { merchantDepsD1 } from "@/lib/google/merchant/config.d1";
import { googleMerchantPageDataD1 } from "@/lib/google/merchant/settings.page-data.d1";
import { merchantStatus } from "@/lib/google/merchant/status";
import { guard } from "./guarded";

export const loadGoogleMerchant = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  // Streamed: Google is asked on every view and may be slow. Started first, so it does not queue behind the page's data.
  const status = merchantStatus(merchantDepsD1(db));
  status.catch(() => {});
  return { ...(await googleMerchantPageDataD1(db)()), status };
});
