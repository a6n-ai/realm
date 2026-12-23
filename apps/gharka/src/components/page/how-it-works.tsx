import { ChevronDownIcon, InfoIcon } from "lucide-react";
import type { ReactNode } from "react";

// A closed-by-default note for staff pages: a few plain sentences, or one short list, on how the page's data is used.
export function HowItWorks({ children }: { children: ReactNode }) {
  return (
    <details className="group mx-4 rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <InfoIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        How this works
        <ChevronDownIcon className="ml-auto size-4 shrink-0 text-muted-foreground group-open:rotate-180 motion-safe:transition-transform" aria-hidden="true" />
      </summary>
      <div className="border-t px-4 py-3">
        <div className="grid max-w-3xl gap-2 text-sm text-muted-foreground [&_li]:pl-1 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-1.5 [&_ul]:pl-5">{children}</div>
      </div>
    </details>
  );
}
