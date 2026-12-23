import { EmptyState } from "@foundry/ui/admin/empty-state";
import { ConstructionIcon } from "lucide-react";
import { PageHeader } from "./page-header";

// A console section that exists in TiffinGrab and has not been ported to Ghar Ka yet.
export function NotPorted({ title, description, group }: { title: string; description: string; group?: string }) {
  return (
    <>
      <PageHeader title={title} crumbs={[...(group ? [{ label: group }] : []), { label: title }]} />
      <EmptyState icon={ConstructionIcon} title={`${title} is on its way`} description={description} />
    </>
  );
}
