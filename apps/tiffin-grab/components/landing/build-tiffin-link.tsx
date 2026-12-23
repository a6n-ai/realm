import Link from "@/lib/web/link";
import type { ComponentProps } from "react";

/** A plain link (/subscribe redirects signed-in visitors): a client useSession() cost ~480 ms Worker CPU per public view. */
export function BuildTiffinLink({ href = "/subscribe", ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href?: string }) {
  return <Link prefetch={false} {...props} href={href} />;
}
