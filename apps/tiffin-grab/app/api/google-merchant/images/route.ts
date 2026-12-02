import { handler, problem } from "@foundry/routes";
import { ValidationError } from "@foundry/commons";
import { requirePermission } from "@/lib/auth/guards";
import { imageDeps } from "@/lib/google/merchant/image-deps";
import { setSizeImage } from "@/lib/google/merchant/image-save";

export const dynamic = "force-dynamic";

/** The sizes on sale and the image each has now. */
export const GET = handler(async (): Promise<Response> => {
  await requirePermission({ settings: ["read"] });
  const deps = await imageDeps();
  return Response.json({ sizes: await deps.onSale(), images: await deps.images.get() });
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
  return Response.json({ ok: true });
});
