import { NoAccessView } from "@/components/auth/no-access-view";
import { noAccessGate } from "@/lib/auth/auth-gates";

export const dynamic = "force-dynamic";

export default async function NoAccessPage() {
  return <NoAccessView {...await noAccessGate()} />;
}
