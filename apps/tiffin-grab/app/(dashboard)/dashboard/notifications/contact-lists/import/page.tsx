import { requirePagePermission } from "@/lib/auth/guards";
import { ImportView } from "./import-view";

export const dynamic = "force-dynamic";

export default async function ContactListImportPage() {
  await requirePagePermission({ notification: ["read"] });
  return <ImportView />;
}
