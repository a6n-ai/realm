import { notFound, redirect } from "next/navigation";
import { ActivateView } from "@/components/checkout/activate-view";
import { activatePageData } from "@/lib/account/activate.page-data";
import { getSession } from "@/lib/auth/session";

// Looks up an order by deploymentId — render per request, never prerender.
export const dynamic = "force-dynamic";

export default async function ActivatePage({ params }: { params: Promise<{ deploymentId: string }> }) {
  const { deploymentId } = await params;
  // proxy.ts sends cookie-less visitors to /login; this catches an expired session.
  const session = await getSession();
  if (!session?.user) redirect(`/login?callbackUrl=${encodeURIComponent(`/activate/${deploymentId}`)}`);
  const data = await activatePageData(deploymentId, session);
  if (!data) notFound();
  return <ActivateView {...data} />;
}
