import { requirePagePermission } from "@/lib/auth/guards";
import { inquiryImportSources } from "@/lib/inquiries/inquiries-list.page-data";
import { ImportInquiriesView } from "./import-view";

export default async function ImportInquiriesPage() {
  await requirePagePermission({ inquiry: ["import"] });
  return <ImportInquiriesView sources={await inquiryImportSources()} />;
}
