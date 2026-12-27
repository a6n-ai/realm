import { cn } from "@foundry/ui/cn";
import { CalendarDays, Check, ClipboardList, CreditCard, Truck, User, UtensilsCrossed, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = { Plan: ClipboardList, Meals: UtensilsCrossed, Dates: CalendarDays, Account: User, Delivery: Truck, Payment: CreditCard };

/** Named stops on one line: done ones tick, the current one is filled. A step past the last ticks them all. Steps that `canOpen` are buttons. */
export function StepProgress({ step, names, canOpen, onOpen }: { step: number; names: readonly string[]; canOpen?: (step: number) => boolean; onOpen?: (step: number) => void }) {
  const current = Math.max(1, step);
  return (
    <nav aria-label="Progress" className="@container">
      <ol className="grid" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
        {names.map((name, i) => {
          const done = i + 1 < current;
          const on = i + 1 === current;
          const Icon = ICONS[name];
          const open = canOpen?.(i + 1);
          const Stop = open ? "button" : "span";
          return (
            <li key={name} data-step={done ? "done" : on ? "now" : "next"} aria-current={on ? "step" : undefined} className="relative">
              <Stop
                {...(open && { type: "button" as const, onClick: () => onOpen?.(i + 1) })}
                className={cn("flex min-h-11 w-full flex-col items-center gap-1.5 rounded-xl", open && "group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring")}
              >
                <span
                  className={cn(
                    "relative z-10 grid size-6 place-items-center sm:size-8 rounded-full border-2 transition-[background-color,color,border-color,box-shadow] duration-300 motion-reduce:transition-none",
                    done && "border-brand bg-brand text-cream",
                    on && "border-ink bg-ink text-cream ring-3 ring-ink/15",
                    !done && !on && "border-ink/25 bg-card text-muted-foreground",
                    "group-hover:ring-3 group-hover:ring-ink/15",
                  )}
                >
                  {on ? <span aria-hidden className="absolute inset-0 rounded-full bg-ink/35 motion-safe:animate-[ping_2.6s_cubic-bezier(0,0,0.2,1)_infinite] motion-reduce:hidden" /> : null}
                  {done ? <Check aria-hidden className="size-3 sm:size-4" strokeWidth={3} /> : Icon ? <Icon aria-hidden className="size-3 sm:size-4" /> : i + 1}
                </span>
                <span className={cn("type-caption whitespace-nowrap", on ? "font-semibold text-foreground" : "text-muted-foreground group-hover:text-foreground @max-[19rem]:sr-only")}>{name}</span>
              </Stop>
              {i < names.length - 1 ? (
                <span aria-hidden className="absolute top-3 left-[calc(50%+1rem)] h-0.5 w-[calc(100%-2rem)] sm:top-4 sm:left-[calc(50%+1.5rem)] sm:w-[calc(100%-3rem)] -translate-y-1/2 overflow-hidden rounded-full bg-ink/15">
                  <span className={cn("block h-full origin-left bg-brand transition-transform duration-500 ease-(--ease-soft) motion-reduce:transition-none", done ? "scale-x-100" : "scale-x-0")} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
