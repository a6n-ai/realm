import { personalizationService } from "@/lib/services/personalization.service";
import { redirect } from "@/lib/web/navigation";
import { onWelcome } from "./on-welcome";

/** The /me layout's welcome rule: to the questions until they are done, off them once they are (unless editing). */
export async function enforceWelcome(visit: { pathname: string; search: string }): Promise<void> {
  const done = await personalizationService.isCompleteForCustomer();
  const welcome = onWelcome(visit.pathname);
  if (!done && !welcome) redirect("/me/welcome");
  if (done && welcome && !visit.search.includes("edit=1")) redirect("/me");
}
