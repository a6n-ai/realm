import { permanentRedirect } from "next/navigation";
import { signupTarget } from "@/lib/auth/signup-target";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  permanentRedirect(signupTarget((await searchParams).ref));
}
