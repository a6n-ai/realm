import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

// Keeps old links working.
export const Route = createFileRoute("/_auth/lock")({
  beforeLoad: () => redirect("/login"),
});
