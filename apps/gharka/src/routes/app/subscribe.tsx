import { createFileRoute, redirect } from "@tanstack/react-router";
import { getSiteUrls } from "../../lib/site.fns";
import { type ChoiceSearch, parseChoices } from "../../lib/subscribe/choices";

// Old links: the stepper now runs on the public site, from the account step.
export const Route = createFileRoute("/app/subscribe")({
  validateSearch: (search: Record<string, unknown>): ChoiceSearch => parseChoices(search),
  beforeLoad: async ({ search }) => {
    const { publicUrl } = await getSiteUrls();
    const url = new URL("/plan", publicUrl);
    for (const [k, v] of Object.entries({ ...search, step: 4 })) if (v !== undefined) url.searchParams.set(k, String(v));
    throw redirect({ href: url.href });
  },
});
