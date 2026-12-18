import { handler } from "@foundry/routes";
import { requirePermission } from "@/lib/auth/guards.d1";
import { db } from "@/db/d1/client";
import { googleMerchantD1 } from "@/lib/google/merchant/store-config.d1";

export const dynamic = "force-dynamic";

/** What the running (or last) sync has done so far. A route, not a server action: actions queue behind the sync that is still running. */
export const GET = handler(async (): Promise<Response> => {
  await requirePermission({ settings: ["read"] });
  const cfg = await googleMerchantD1(db).get();
  return Response.json({ running: cfg.syncStartedAt !== null, lines: cfg.syncLog }, { headers: { "Cache-Control": "no-store" } });
});
