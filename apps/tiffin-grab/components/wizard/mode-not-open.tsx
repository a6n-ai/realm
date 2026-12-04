import type { ReactNode } from "react";

/** A template with nothing to sell: say so instead of offering the other template's plans. */
export function ModeNotOpen({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <div className="customer-app mx-auto flex min-h-[70dvh] w-full max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {text ? <p className="text-sm text-muted-foreground">{text}</p> : null}
      </div>
      <div className="flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  );
}
