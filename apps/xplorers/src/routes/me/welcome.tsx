import { PageLoading } from "@foundry/navigation/page-loading";
import { createFileRoute } from "@tanstack/react-router";
import { QuestionScreen } from "@/components/customer/welcome/question-screen";
import { loadMeWelcome } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/welcome")({
  validateSearch: (s: Record<string, unknown>) => ({ edit: typeof s.edit === "string" ? s.edit : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeWelcome({ data: deps }),
  pendingComponent: () => <PageLoading layout="form" rows={3} className="mx-auto w-full max-w-xl" />,
  component: function MeWelcome() {
    return <QuestionScreen {...Route.useLoaderData()} />;
  },
});
