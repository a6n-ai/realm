import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_public/")({
  component: () => (
    <main data-page="public-home" className="mx-auto grid max-w-sm gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold">Gharka</h1>
      <p className="text-muted-foreground">Placeholder public page.</p>
    </main>
  ),
});
