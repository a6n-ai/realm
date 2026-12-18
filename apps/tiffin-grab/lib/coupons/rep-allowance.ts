import { getAppSettings } from "@/lib/wire/settings.d1";

// The allowance day is the app-settings timezone's calendar day; the `ist_date` column holds that date despite its
// name.
export async function repAllowanceZone(): Promise<string> {
  return (await getAppSettings()).timezone;
}

export { repAllowanceFor, type RepAllowance } from "./rep-allowance-for";
