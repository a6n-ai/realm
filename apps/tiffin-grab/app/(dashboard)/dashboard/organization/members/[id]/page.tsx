import { redirect } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { memberPageHref } from "@/lib/services/organization.page-data";

export default async function MemberRedirect({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ member: ["update"] });
  redirect(await memberPageHref((await params).id));
}
