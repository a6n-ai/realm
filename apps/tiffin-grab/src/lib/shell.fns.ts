import { getAppSettings } from "@/lib/settings";
import { publicFn } from "./guarded.fns";

export const loadShellSettings = publicFn({ name: "loadShellSettings", reason: "app-wide display settings: the Next dashboard layout hands the same two values to every page" }, async () => {
  const { timezone, currency } = await getAppSettings();
  return { timezone, currency };
});
