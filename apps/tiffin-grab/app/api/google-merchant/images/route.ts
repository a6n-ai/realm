import { handler, problem } from "@foundry/routes";
import { ValidationError } from "@foundry/commons";
import { requirePermission } from "@/lib/auth/guards.d1";
import { auditMerchant } from "@/lib/google/merchant/audit";
import { db } from "@/db/d1/client";
import { loadImagesD1 } from "@/lib/google/merchant/details-store.d1";
import { imageDeps } from "@/lib/google/merchant/image-deps";
import { setSizeImage } from "@/lib/google/merchant/image-save";

export const dynamic = "force-dynamic";

export const GET = handler(async (): Promise<Response> => {
  await requirePermission({ settings: ["read"] });
  const deps = await imageDeps();
  return Response.json({ sizes: await deps.onSale(), images: await loadImagesD1(db) });
});

/** Saves the image of one meal size: the same rule as the Choose image button, for the seed script. The file is uploaded first through /api/files/upload. */
export const POST = handler(async (request: Request): Promise<Response> => {
  await requirePermission({ settings: ["write"] });
  const body = (await request.json().catch(() => null)) as { mealKey?: unknown; url?: unknown } | null;
  if (typeof body?.mealKey !== "string" || (body.url !== null && typeof body.url !== "string")) return problem(400, "Send { mealKey, url }");
  try {
    await setSizeImage(body.mealKey, body.url, await imageDeps());
  } catch (e) {
    if (e instanceof ValidationError) return problem(400, e.message);
    throw e;
  }
  await auditMerchant({ _action: body.url === null ? "google_merchant_image_removed" : "google_merchant_image_saved", mealKey: body.mealKey, via: "api" });
  return Response.json({ ok: true });
});
