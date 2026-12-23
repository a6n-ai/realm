import { PriceTable } from "@/components/marketing/ui";

/** The studio-wide length x weekday/weekend table; the rows come from app settings. */
export function GlobalPriceTable({ rows }: { rows: string[][] }) {
  if (rows.length === 0) return <p className="xl-body">Prices are on request. Get in touch and we will help you plan.</p>;
  return <PriceTable caption="Per child" columns={["Duration", "Mon–Thu", "Fri–Sun"]} rows={rows} />;
}
