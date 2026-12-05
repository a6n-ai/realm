import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { contactListPageData } from "@/lib/notifications/contact-lists.page-data";
import { ContactListView } from "./contact-list-view";

export const dynamic = "force-dynamic";

export default async function ContactListPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ notification: ["read"] });
  const { id } = await params;
  const data = await contactListPageData(id);
  if (!data) notFound();
  return <ContactListView {...data} />;
}
