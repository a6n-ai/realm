import { createServerFn } from "@tanstack/react-start";
import { zonedDateIso } from "@foundry/commons";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { parseIsoDate } from "@/lib/dates/iso-date";
import { requestNow } from "@/lib/dates/request-now";
import { listDayDeliveryStatuses } from "@/lib/deliveries/day-deliveries";
import { holidaysOn } from "@/lib/deliveries/holidays.service";
import { dailyLabelSheet } from "@/lib/menu/daily-labels.service";
import { getKitchenPackingSheet } from "@/lib/menu/kitchen-packing-sheet.service";
import { getAppSettings } from "@/lib/settings";
import { guard } from "./guarded";

export const loadLabels = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ date: z.string().optional(), category: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ delivery: ["read"] });
    const { timezone } = await getAppSettings();
    const categories = (await foodCategoryRef()).filter((c) => c.active).map((c) => ({ key: c.key, name: c.name }));
    const category = categories.find((c) => c.key === data.category)?.key ?? "tiffin";
    // Default to today in the app timezone, the same clock the rest of the app runs on.
    const today = zonedDateIso(requestNow(), timezone);
    const date = parseIsoDate(data.date) ?? today;
    const [sheet, packing, deliveries, closed] = await Promise.all([
      dailyLabelSheet(date, category),
      getKitchenPackingSheet(date, category),
      listDayDeliveryStatuses(date, category),
      getSession().then(resolveSessionVisibleOrgIds).then((visible) => holidaysOn(date, visible)),
    ]);
    return {
      date,
      today,
      category,
      categories,
      labels: sheet.labels,
      counts: sheet.counts,
      byRoute: sheet.byRoute,
      weekStart: sheet.weekStart,
      menuReleased: sheet.menuWeekPublicId != null,
      missingMenu: sheet.missingMenu,
      packing,
      deliveries,
      closed: closed.map((h) => ({ name: h.name, organizationName: h.organizationName })),
    };
  });
