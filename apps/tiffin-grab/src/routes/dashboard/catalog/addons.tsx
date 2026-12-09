import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

// Keeps old links working.
export const Route = createFileRoute("/dashboard/catalog/addons")({
  beforeLoad: () => redirect("/dashboard/catalog/dishes"),
});
