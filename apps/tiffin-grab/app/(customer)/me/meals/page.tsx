import { permanentRedirect } from "next/navigation";
import { mealsTarget } from "@/lib/account/legacy-redirects";

// Keeps old links and emails alive.
export default async function LegacyMealsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  permanentRedirect(mealsTarget((await searchParams).date));
}
