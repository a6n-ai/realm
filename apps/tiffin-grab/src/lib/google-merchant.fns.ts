import { createServerFn } from "@tanstack/react-start";
import { merchantDeps } from "@/lib/google/merchant/config";
import { googleMerchantPageData } from "@/lib/google/merchant/settings.page-data";
import { merchantStatus } from "@/lib/google/merchant/status";
import { guard } from "./guarded";

export const loadGoogleMerchant = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const page = await googleMerchantPageData();
  // Streamed: Google is asked on every view and may be slow.
  return { ...page, status: merchantStatus(merchantDeps) };
});
