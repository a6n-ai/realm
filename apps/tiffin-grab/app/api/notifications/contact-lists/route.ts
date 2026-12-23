import { readJson } from "@foundry/commons/util/http";
import { problem } from "@foundry/routes";
import { createContactListSchema } from "@relay/engine";
import { createContactList, listContactLists } from "@/lib/wire/campaign-routes.d1";
import { adminRoute } from "@/lib/notifications/admin-route";

export const GET = adminRoute(() => listContactLists());

export const POST = adminRoute(async (req) => {
  const parsed = await readJson(req, createContactListSchema);
  if (!parsed.success) return problem(400, parsed.error.issues[0]?.message ?? "Invalid request");
  return createContactList(parsed.data);
});
