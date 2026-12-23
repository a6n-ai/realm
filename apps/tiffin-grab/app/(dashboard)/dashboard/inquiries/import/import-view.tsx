import { UploadIcon } from "lucide-react";
import { PageShell, PageHeader, SectionCard } from "@/components/ds";
import { ImportForm } from "./import-form";

export function ImportInquiriesView({ sources }: { sources: { key: string; label: string }[] }) {
  return (
    <PageShell>
      <PageHeader
        icon={UploadIcon}
        title="Import inquiries"
        subtitle="Bulk-create or update inquiries from an Excel sheet."
      />
      <SectionCard title="Upload">
        <ImportForm sources={sources} />
      </SectionCard>
    </PageShell>
  );
}
