import { createFileRoute } from "@tanstack/react-router";
import { ForgotForm } from "@/app/(auth)/forgot-password/forgot-form";

export const Route = createFileRoute("/_auth/forgot-password")({ component: ForgotForm });
