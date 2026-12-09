import { createFileRoute } from "@tanstack/react-router";
import { BookView } from "@/app/(customer)/me/book/book-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeBook } from "../../lib/customer.fns";

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

export const Route = createFileRoute("/me/book")({
  validateSearch: (s: Record<string, unknown>) => ({ session: str(s.session), class: str(s.class), from: str(s.from), to: str(s.to), date: str(s.date) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeBook({ data: deps }),
  pendingComponent: PageSkeleton,
  component: function MeBook() {
    return <BookView {...Route.useLoaderData()} />;
  },
});
