import { readBody } from "@foundry/commons/util/http";
import { getAudienceCount } from "@/lib/wire/campaign-routes.d1";
import { adminRoute } from "@/lib/notifications/admin-route";

/**
 * Live count for the audience builder. Calls the SAME shared audience logic
 * the send uses, so the number an admin approves is the number that gets mailed.
 */
export const POST = adminRoute(async (req) => {
  const audience = await readBody<Parameters<typeof getAudienceCount>[0]>(req, {});
  return getAudienceCount(audience);
});
