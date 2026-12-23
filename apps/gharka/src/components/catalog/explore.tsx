import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import dalPlate from "../../assets/plates/dal-tadka.webp";
import planPlate from "../../assets/plates/balanced.webp";
import menuPlate from "../../assets/plates/palak-paneer.webp";
import { CARD, Plate, SplitTitle } from "../home/parts";

const WAYS = [
  { to: "/plans", title: "All meal plans", body: "Sizes, calories and the price for a day.", plate: planPlate },
  { to: "/dishes", title: "Every dish", body: "What we cook and what goes in it.", plate: dalPlate },
  { to: "/menu", title: "This week's menu", body: "What is cooking each day.", plate: menuPlate },
] as const;

/** The way into the catalogue from any public page. `here` drops the card for the page already open. */
export function Explore({ className, here }: { className?: string; here?: (typeof WAYS)[number]["to"] }) {
  const ways = WAYS.filter((w) => w.to !== here);
  return (
    <section aria-label="Plans and dishes" className={className}>
      <SplitTitle lead="Plans and dishes," rest="all in one place" />
      <ul className={cn("mt-5 grid gap-4 sm:gap-6", ways.length === 2 ? "sm:grid-cols-2" : "lg:grid-cols-3")}>
        {ways.map((w) => (
          <li key={w.to} data-card className={cn(CARD, "relative flex items-center gap-4 p-4 sm:p-6")}>
            <Plate src={w.plate} className="w-16 sm:w-36" />
            <div className="min-w-0 flex-1">
              <h3 className="type-title font-semibold sm:type-h3">{w.title}</h3>
              <p className="mt-1 type-body-s text-pretty text-muted-foreground">{w.body}</p>
            </div>
            <ArrowRight aria-hidden className="size-5 shrink-0" />
            <Link to={w.to} aria-label={w.title} className="absolute inset-0 rounded-[1.75rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
          </li>
        ))}
      </ul>
    </section>
  );
}
