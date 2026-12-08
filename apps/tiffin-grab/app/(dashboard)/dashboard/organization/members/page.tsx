import { redirect } from "next/navigation";
import { membersTarget } from "../redirects";

export default async function MembersRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  redirect(membersTarget(await searchParams));
}
