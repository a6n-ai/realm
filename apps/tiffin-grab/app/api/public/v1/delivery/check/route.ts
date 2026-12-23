import { loadPublic } from "@/lib/wire/public-site.d1";
import { normalizePostal, POSTAL_HINT } from "@/lib/public-api/postal";
import { publicError, publicJson } from "@/lib/public-api/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const postal = normalizePostal(new URL(req.url).searchParams.get("postal"));
  if (!postal) return publicError(400, POSTAL_HINT);
  return publicJson(await loadPublic.check(postal));
}
