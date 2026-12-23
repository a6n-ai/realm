import { createFileRoute, redirect } from "@tanstack/react-router";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { loadLogin } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/login")({
  loader: async () => {
    const data = await loadLogin();
    if ("redirectTo" in data) throw redirect({ href: data.redirectTo });
    return data.form;
  },
  component: function Login() {
    return <LoginForm {...Route.useLoaderData()} />;
  },
});
