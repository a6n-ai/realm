import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/app/home")({
  component: () => (
    <main data-page="app-home" className="mx-auto grid max-w-sm gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold">Your account</h1>
      <p className="text-muted-foreground">Placeholder page. There is nothing here yet.</p>
    </main>
  ),
});
