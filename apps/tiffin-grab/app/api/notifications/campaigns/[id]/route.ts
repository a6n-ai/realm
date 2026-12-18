import { readBody } from "@foundry/commons/util/http";
import { problem } from "@foundry/routes";
import { setCampaignBrandSchema } from "@relay/engine";
import { deleteCampaign, renameCampaign, setCampaignBrand } from "@/lib/wire/campaign-routes.d1";
import { SITES } from "@/lib/brand";
import { adminIdRoute } from "@/lib/notifications/admin-route";
import { assertOldEngineOpen } from "@/lib/relay/old-engine-gate.d1";

export const DELETE = adminIdRoute((_req, id) => deleteCampaign(id));

export const PATCH = adminIdRoute(async (req, id) => {
  const body = await readBody<{ name?: unknown; brand?: unknown } | null>(req);
  if (body && "brand" in body) {
    const parsed = setCampaignBrandSchema.safeParse(body);
    if (!parsed.success || (parsed.data.brand !== null && !(SITES as readonly string[]).includes(parsed.data.brand))) {
      return problem(400, "Pick a known sender brand");
    }
    assertOldEngineOpen(parsed.data.brand);
    return setCampaignBrand(id, parsed.data.brand);
  }
  if (typeof body?.name !== "string") return problem(400, "Name the campaign");
  return renameCampaign(id, body.name);
});
