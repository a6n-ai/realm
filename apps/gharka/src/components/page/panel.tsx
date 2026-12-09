import type { ReactNode } from "react";

// One large framed panel for a list or its empty state; ResourceTable drops its own inset inside it.
// `flush` for a page that already pads its content.
export function Panel({ children, flush }: { children: ReactNode; flush?: boolean }) {
  return (
    <div data-slot="card-content" className={`${flush ? "" : "mx-4 mb-4 "}overflow-hidden rounded-xl border bg-card`}>
      {children}
    </div>
  );
}
