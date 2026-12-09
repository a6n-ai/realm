import { lengthLabel, money } from "@/lib/pricing/price-line";
import { getAppClock, getDefaultPrices } from "@/lib/services/app-settings.service";

/** The studio-wide length x weekday/weekend table as display rows; empty when no prices are set. */
export async function priceTableData(): Promise<string[][]> {
  const [table, { currency }] = await Promise.all([getDefaultPrices(), getAppClock()]);
  return Object.entries(table)
    .filter(([key]) => key.startsWith("len:"))
    .map(([key, cell]) => [Number(key.slice(4)), cell] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([minutes, cell]) => [
      lengthLabel(minutes),
      cell.weekday != null ? money(cell.weekday, currency) : "-",
      cell.weekend != null ? money(cell.weekend, currency) : "-",
    ]);
}
