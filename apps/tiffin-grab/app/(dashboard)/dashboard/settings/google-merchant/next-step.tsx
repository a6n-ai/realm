import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import type { SetupStep } from "@/lib/google/merchant/setup-steps";
import { GLASS } from "./glass";

/** Where setup stands and the one thing to do next. Floats over the page, so it is the glass layer. */
export function NextStep({ steps, next, completed }: { steps: SetupStep[]; next: SetupStep; completed: number }) {
  const external = next.href.startsWith("https://");
  return (
    <div role="region" aria-label="Setup progress" className={cn("sticky top-2 z-20 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl px-4 py-3", GLASS)}>
      <div className="flex min-w-0 flex-col gap-2">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {completed} of {steps.length - 1} done
          </span>
          <span className="font-medium">Next: {next.label}</span>
          {next.detail ? <span className="text-muted-foreground">{next.detail}</span> : null}
        </p>
        <ol className="flex items-center gap-1.5" aria-label="Setup steps">
          {steps.map((s) => (
            <li key={s.id} title={s.label} className={cn("h-1.5 w-8 rounded-full transition-colors duration-300 motion-reduce:transition-none", s.done ? "bg-primary" : s.id === next.id ? "bg-primary/40" : "bg-muted")}>
              <span className="sr-only">
                {s.label}: {s.done ? "done" : s.id === next.id ? "next" : "to do"}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <Button size="sm" render={<a href={next.href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} />}>
        {next.id === "review" ? <CheckIcon aria-hidden className="size-4" /> : null}
        {next.id === "review" ? "Open Merchant Center" : "Go there"}
        {next.id === "review" ? null : <ArrowRightIcon aria-hidden className="size-4" />}
      </Button>
    </div>
  );
}
