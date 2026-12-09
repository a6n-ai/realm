import { personalizationService } from "@/lib/services/personalization.service";
import { redirect } from "@/lib/web/navigation";

export async function welcomePageData(edit: boolean) {
  const question = await personalizationService.nextForCustomer(edit ? { edit: true } : undefined);
  if (!question) redirect(edit ? "/me/account?section=about" : "/me");
  return { question, edit };
}
