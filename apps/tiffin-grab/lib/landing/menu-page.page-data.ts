import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { menuService } from "@/lib/menu/menu.service";
import { shapeMenuPage } from "./menu-page.shape";

export async function menuPageData(organizationId: string | null) {
  const [pub, { timezone, currency }, catalog] = await Promise.all([menuService.getPublishedWeek("tiffin", undefined, organizationId), getAppSettings(), loadCatalogSnapshot(organizationId)]);
  const picks = pub ? await menuService.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks) : null;
  return shapeMenuPage({ pub, picks, timezone, currency, catalog });
}
