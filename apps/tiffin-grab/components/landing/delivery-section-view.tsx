import type { Region } from "@foundry/region-map";
import { DeliveryCheck } from "@/components/landing/delivery-check";
import type { deliverySectionData } from "@/lib/landing/delivery-section.page-data";
// Built by @foundry/region-map's build-region script; gta.svg beside it is the drawing.
import gta from "@/public/landing/maps/gta.json";

export type DeliveryLook = { heading?: "h1" | "h2"; meal?: string; start?: { href: string; label: string } };

export function DeliverySectionView({ heading: H = "h2", meal = "tiffin", start, origin, rings, areas, districts, runs }: Awaited<ReturnType<typeof deliverySectionData>> & DeliveryLook) {
  return (
    <div className="tg-wrap">
      <div className="tg-deliver__head">
        <H id="tg-deliver" className="tg-h2">Do we deliver to <span className="c-accent">you?</span></H>
        <p className="tg-lede">
          {areas.length > 0 ? `${areas.length} areas across the GTA, and growing. ` : ""}Tap your area on the map to see when your {meal} arrives.
        </p>
      </div>
      <DeliveryCheck origin={origin} rings={rings} areas={areas} region={gta as Region} districts={districts} runs={runs} meal={meal} start={start} />
    </div>
  );
}
