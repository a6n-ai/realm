import { EmptyState } from "@foundry/ui/admin/empty-state";
import { MegaphoneIcon } from "lucide-react";

export function NotSetUp({ title = "Campaigns are not set up" }: { title?: string }) {
  return <EmptyState icon={MegaphoneIcon} title={title} description="This kitchen has no Relay key yet. An owner adds it in the account Secrets Store, then this page works." />;
}
