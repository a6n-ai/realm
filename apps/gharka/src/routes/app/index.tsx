import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/app/")({
  component: () => (
    <main data-page="app-index" className="admin-ui mx-auto grid max-w-sm gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold">Gharka app</h1>
      <p className="text-muted-foreground">Placeholder app page.</p>
    </main>
  ),
});
