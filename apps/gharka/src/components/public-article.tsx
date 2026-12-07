import type { ReactNode } from "react";

export function PublicArticle({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid w-full max-w-6xl content-start gap-6 px-5 py-10 sm:px-8 sm:py-16 lg:grid-cols-12 lg:gap-8">
      <p className="font-mono text-caption uppercase tracking-[0.2em] text-muted-foreground lg:col-span-3 lg:pt-3">{label}</p>
      <article className="lg:col-span-9">
        <h1 className="border-b-4 border-double border-foreground/80 pb-4 text-display-l font-bold leading-none tracking-tighter">{title}</h1>
        <div className="mt-6 grid max-w-xl gap-4 text-lede text-muted-foreground">{children}</div>
      </article>
    </main>
  );
}
