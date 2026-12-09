import { createFileRoute } from "@tanstack/react-router";
import { SignupForm } from "@/app/(auth)/signup/signup-form";
import { loadSignup } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/signup")({
  loader: () => loadSignup(),
  component: function Signup() {
    return <SignupForm {...Route.useLoaderData()} />;
  },
});
