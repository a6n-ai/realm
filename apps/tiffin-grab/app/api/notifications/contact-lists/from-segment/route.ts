import { readJson } from "@foundry/commons/util/http";
import { problem } from "@foundry/routes";
import { createContactListFromSegmentSchema } from "@relay/engine";
import { createContactListFromSegment } from "@/lib/wire/campaign-routes.d1";
import { adminRoute } from "@/lib/notifications/admin-route";

export const POST = adminRoute(async (req) => {
  const parsed = await readJson(req, createContactListFromSegmentSchema);
  if (!parsed.success) return problem(400, parsed.error.issues[0]?.message ?? "Invalid request");
  return createContactListFromSegment(parsed.data);
});
