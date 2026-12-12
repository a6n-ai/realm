import { EmptyState } from "@foundry/ui/admin/empty-state";
import { MegaphoneIcon } from "lucide-react";

export function NotSetUp() {
  return <EmptyState icon={MegaphoneIcon} title="Campaigns are not set up" description="This kitchen has no Relay key yet. An owner adds it in the account Secrets Store, then this page works." />;
}
