import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

// Keeps old links working.
export const Route = createFileRoute("/_auth/lock")({
  beforeLoad: () => redirect("/login"),
});
