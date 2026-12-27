import { db } from "@/db/d1/client";
import { foodCategoryRef as foodCategoryRefD1, rulesFor as rulesForD1, templateFor as templateForD1 } from "@/lib/catalog/food-category-ref.d1";
import { listDayDeliveryStatuses as listDayD1 } from "@/lib/deliveries/day-deliveries.d1";
import { dailyLabelSheet as labelsD1 } from "@/lib/menu/daily-labels.service.d1";
import { getKitchenPackingSheet as packingD1 } from "@/lib/menu/kitchen-packing-sheet.service.d1";
import { getMealTypes as getMealTypesD1 } from "@/lib/menu/meal-types-settings.d1";
import { visible } from "@/lib/wire/viewer.d1";
/** Kitchen sheets and category helpers with the same names and arguments as the Postgres services, bound to the signed-in staff member and the Worker's D1 database. */
export const foodCategoryRef = () => foodCategoryRefD1(db);
export const rulesFor = (key: string) => rulesForD1(db, key);
export const templateFor = (key: string) => templateForD1(db, key);
export const getMealTypes = () => getMealTypesD1(db);
export const dailyLabelSheet = async (date: string, category?: string) => labelsD1(db, date, await visible(), category);
export const getKitchenPackingSheet = async (date: string, category?: string) => packingD1(db, date, await visible(), category);
export const listDayDeliveryStatuses = async (date: string, category?: string) => listDayD1(db, date, await visible(), category);
