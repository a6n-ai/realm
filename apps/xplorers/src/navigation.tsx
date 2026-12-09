import type { NavigationAdapter } from "@foundry/ui/navigation";
import Link from "@/lib/web/link";
import { usePathname, useRouter, useSearchParams } from "@/lib/web/navigation";

export const tanstackNavigation: NavigationAdapter = { Link, useRouter, usePathname, useSearchParams };
