import { bulkTemplatesPageData } from "@/lib/notifications/templates.page-data";
import { BulkTemplatesView } from "./bulk-templates-view";

export async function BulkTemplates() {
  return <BulkTemplatesView data={await bulkTemplatesPageData()} />;
}
