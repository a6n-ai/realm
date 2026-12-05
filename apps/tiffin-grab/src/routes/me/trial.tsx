import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

// Trials are chosen inside the subscribe wizard (Bundle step).
export const Route = createFileRoute("/me/trial")({
  beforeLoad: () => redirect("/me/renew"),
});
