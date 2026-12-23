import { createServerFn } from "@tanstack/react-start";
import { calendarSearch } from "@/lib/marketing/calendar-search";
import { classPageData, classesPageData, classSectionPageData, type ClassSectionKey } from "@/lib/marketing/classes.page-data";
import { homePageData } from "@/lib/marketing/home.page-data";
import { priceTableData } from "@/lib/marketing/price-table.page-data";
import { marketingShellData } from "@/lib/marketing/shell.page-data";
import { whatsOnPageData } from "@/lib/marketing/whats-on.page-data";
import { publicAccess } from "./guarded";

export const loadMarketingShell = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("public marketing page");
  return marketingShellData();
});

export const loadHome = createServerFn({ method: "GET" })
  .validator(calendarSearch)
  .handler(async ({ data }) => {
    publicAccess("public marketing page");
    return homePageData(data);
  });

export const loadWhatsOn = createServerFn({ method: "GET" })
  .validator(calendarSearch)
  .handler(async ({ data }) => {
    publicAccess("public marketing page");
    return whatsOnPageData(data);
  });

export const loadClasses = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("public marketing page");
  return classesPageData();
});

export const loadClass = createServerFn({ method: "GET" })
  .validator((id: unknown) => String(id).slice(0, 80))
  .handler(async ({ data }) => {
    publicAccess("public marketing page");
    return classPageData(data);
  });

export const loadClassSection = createServerFn({ method: "GET" })
  .validator((key: unknown): ClassSectionKey => (key === "kids" ? "kids" : "families"))
  .handler(async ({ data }) => {
    publicAccess("public marketing page");
    return classSectionPageData(data);
  });

export const loadPriceTable = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("public marketing page");
  return { rows: await priceTableData() };
});
