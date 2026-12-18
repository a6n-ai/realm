import type { ReactNode } from "react";
import { can } from "@/lib/auth/guards.d1";

/** Load a section's data inside the children, not above, so a refused viewer triggers no read. */
export async function Can({ perms, children, fallback = null }: { perms: Record<string, string[]>; children: ReactNode; fallback?: ReactNode }) {
  return (await can(perms)) ? children : fallback;
}

export { NoAccessNote } from "./no-access-note";
