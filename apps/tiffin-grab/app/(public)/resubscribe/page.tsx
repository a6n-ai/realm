import { ResubscribeView } from "@/components/notifications/resubscribe-view";

export const dynamic = "force-dynamic";

export default async function ResubscribePage({ searchParams }: { searchParams: Promise<{ address?: string; token?: string }> }) {
  return <ResubscribeView {...await searchParams} />;
}
