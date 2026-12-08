import { UnsubscribeView } from "@/components/notifications/unsubscribe-view";
import { unsubscribePageData, type UnsubscribeParams } from "@/lib/notifications/unsubscribe.page-data";

// Reads the request URL and writes, so it can never be prerendered or cached.
export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<UnsubscribeParams> }) {
  return <UnsubscribeView {...await unsubscribePageData(await searchParams)} />;
}
