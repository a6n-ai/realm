import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { clientPageData } from "@/lib/services/organization.page-data";
import { ClientView } from "./client-view";

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ member: ["update"] });
  const client = await clientPageData((await params).id);
  if (!client) notFound();
  return <ClientView {...client} />;
}
