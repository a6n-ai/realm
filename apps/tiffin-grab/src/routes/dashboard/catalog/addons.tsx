import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

// Add-ons live as a tab on Dishes & Categories; keep old links working.
export const Route = createFileRoute("/dashboard/catalog/addons")({
  beforeLoad: () => redirect("/dashboard/catalog/dishes"),
});
