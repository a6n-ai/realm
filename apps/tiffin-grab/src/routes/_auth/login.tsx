import { createFileRoute, redirect } from "@tanstack/react-router";
import { LoginView } from "@/components/auth/login-view";
import { LOGIN_PAGE } from "@/lib/auth/login-meta";
import { loadLogin } from "../../lib/auth-pages.fns";
import { pageHead } from "../../lib/page-head";

export const Route = createFileRoute("/_auth/login")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loader: async () => {
    const data = await loadLogin();
    if ("redirectTo" in data) throw redirect({ href: data.redirectTo });
    return data;
  },
  head: ({ loaderData }) => (loaderData ? pageHead(LOGIN_PAGE, loaderData.origin) : {}),
  component: function Login() {
    return <LoginView {...Route.useLoaderData().form} />;
  },
});
