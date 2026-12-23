import { createFileRoute } from "@tanstack/react-router";
import { ForgotForm } from "@/app/(auth)/forgot-password/forgot-form";

export const Route = createFileRoute("/_auth/forgot-password")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  component: ForgotForm,
});
