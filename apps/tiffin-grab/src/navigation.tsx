import type { NavigationAdapter } from "@foundry/ui/navigation";
import Link from "@/lib/web/link";
import { usePathname, useRouter, useSearchParams } from "@/lib/web/navigation";

// lib/web already holds the ported-path and area-boundary rules; this adapter only re-exports them.
export const tanstackNavigation: NavigationAdapter = { Link, useRouter, usePathname, useSearchParams };
