import { loadPublic } from "@/lib/wire/public-site.d1";
import { publicJson } from "@/lib/public-api/respond";
export const dynamic = "force-dynamic";

export const GET = async () => publicJson(await loadPublic.promotions());
