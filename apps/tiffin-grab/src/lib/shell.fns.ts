import { createServerFn } from "@tanstack/react-start";
import { getAppSettings } from "@/lib/settings";
import { publicAccess } from "./guarded";

export const loadShellSettings = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("app-wide display settings: the Next dashboard layout hands the same two values to every page");
  const { timezone, currency } = await getAppSettings();
  return { timezone, currency };
});
