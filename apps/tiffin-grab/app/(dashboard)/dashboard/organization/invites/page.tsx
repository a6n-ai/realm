import { redirect } from "next/navigation";
import { invitesTarget } from "../redirects";

export default async function InvitesRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  redirect(invitesTarget(await searchParams));
}
