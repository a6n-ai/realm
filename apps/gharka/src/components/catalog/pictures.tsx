import { cn } from "@foundry/ui/cn";
import emptyPlate from "../../assets/plates/empty.webp";
import { PHOTOS, PLANS } from "../home/content";
import { Plate } from "../home/parts";
import { Photo } from "../photo";

/** Whether there is a picture of this dish itself, ours or one staff linked. */
export const hasPicture = ({ name, image }: { name: string; image: string | null }) => Boolean(image) || PHOTOS.has(name.toLowerCase());

/** The staff's picture, else the plate we have a photo of, else the faded empty plate: never another dish's food. */
export function DishPicture({ name, image, className }: { name: string; image: string | null; className?: string }) {
  if (image) return <img src={image} alt={name} loading="lazy" width={400} height={400} className={cn("aspect-square shrink-0 rounded-full object-cover shadow-plate", className)} />;
  const photo = PHOTOS.get(name.toLowerCase());
  return <Plate src={photo ?? emptyPlate} faded={!photo} className={className} />;
}

/** A small picture for a list row. Plate is drawn to spill past its box, which at this size runs into the card. */
export function DishThumb({ name, image, className }: { name: string; image: string | null; className?: string }) {
  const photo = PHOTOS.get(name.toLowerCase());
  return (
    <span aria-hidden className={cn("block size-16 shrink-0 overflow-hidden rounded-2xl bg-muted", !image && "p-1", className)}>
      <Photo src={image ?? photo ?? emptyPlate} alt="" loading="lazy" className={cn("size-full", image ? "object-cover" : "object-contain", !image && !photo && "opacity-55")} />
    </span>
  );
}

/** A picture set on the plan in the catalogue wins over the bundled plate, as in the plan stepper. */
export function PlanPicture({ plan, className, eager }: { plan: { key: string; name: string; image: string | null }; className?: string; eager?: boolean }) {
  if (plan.image) return <img src={plan.image} alt={`${plan.name} meal plan`} loading={eager ? "eager" : "lazy"} width={448} height={448} className={cn("aspect-square shrink-0 rounded-full object-cover shadow-plate", className)} />;
  const own = PLANS.find((p) => p.id === plan.key);
  // A phone shows these small; only a wide screen draws one large enough to need the full file.
  return <Plate src={own?.plate ?? emptyPlate} srcSet={own && `${own.small} 240w, ${own.plate} 448w`} sizes="(min-width: 1024px) 336px, 136px" eager={eager} className={className} />;
}
