import type { Db } from "@/db/d1/client";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeMenuPage } from "./menu-page.shape";

export async function menuPageDataD1(db: Db, organizationId: string | null) {
  const menu = menuPublicD1(db);
  const settings = await getAppSettingsD1(db);
  const [pub, catalog] = await Promise.all([menu.getPublishedWeek("tiffin", undefined, organizationId), loadCatalogSnapshotCachedD1(db, settings, organizationId)]);
  const picks = pub ? await menu.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks) : null;
  return shapeMenuPage({ pub, picks, timezone: settings.timezone, currency: settings.currency, catalog });
}
