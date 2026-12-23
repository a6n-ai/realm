import { createFileRoute } from "@tanstack/react-router";
import { VerifyStatus } from "@/app/(auth)/verify-email/verify-status";

export const Route = createFileRoute("/_auth/verify-email")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  component: VerifyStatus,
});
