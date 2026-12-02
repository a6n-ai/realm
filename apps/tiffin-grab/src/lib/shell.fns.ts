import { createServerFn } from "@tanstack/react-start";
import { getAppSettings } from "@/lib/settings";

// App-wide display settings, not permission-gated: the Next dashboard layout hands the same two values to every page.
export const loadShellSettings = createServerFn({ method: "GET" }).handler(async () => {
  const { timezone, currency } = await getAppSettings();
  return { timezone, currency };
});
