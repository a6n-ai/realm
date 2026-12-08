import { permanentRedirect } from "next/navigation";
import { deliveriesTarget } from "@/lib/account/legacy-redirects";

export default async function LegacyDeliveriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  permanentRedirect(deliveriesTarget(await searchParams));
}
