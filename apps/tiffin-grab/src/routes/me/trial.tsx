import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

// Trials are chosen in the subscribe wizard.
export const Route = createFileRoute("/me/trial")({
  beforeLoad: () => redirect("/me/renew"),
});
