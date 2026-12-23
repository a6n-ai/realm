import { readJson } from "@foundry/commons/util/http";
import { z } from "zod";
import { isRateLimited } from "@foundry/commons";
import { requestIp } from "@/lib/runtime/platform";
import { handler, json } from "@foundry/routes";
import { awsPlaceProvider } from "@foundry/places";
import { awsRegion } from "@/lib/runtime/env";

const resolveSchema = z.object({
  placeId: z.string().trim().min(1).optional(),
  address: z.string().trim().min(1),
});

// Fires once per pick, not per keystroke — tighter than suggest's 60/min.
const RESOLVE_LIMIT = 20;
const RESOLVE_WINDOW_MS = 60_000;

// Session-only (the proxy 401s signed-out callers) and always 200: throttled or empty means no coordinates yet.
// Preview only, never persisted, so it uses the non-persist Places bucket, not resolveAndPersist's.
export const POST = handler(async (request: Request): Promise<Response> => {
  const ip = requestIp(request.headers) ?? "unknown";
  if (isRateLimited(ip, RESOLVE_LIMIT, RESOLVE_WINDOW_MS, "address-resolve-ip")) {
    return json({ place: null });
  }

  const parsed = await readJson(request, resolveSchema);
  if (!parsed.success) return json({ place: null });

  const place = await awsPlaceProvider({ region: awsRegion() }).resolve({
    ...parsed.data,
    persist: false,
  });
  return json({ place });
});
