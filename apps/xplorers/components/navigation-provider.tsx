"use client";
import { NavigationProvider, type NavigationAdapter } from "@foundry/ui/navigation";
import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

const nextNavigation: NavigationAdapter = { Link: NextLink, useRouter, usePathname, useSearchParams };

export function AppNavigation({ children }: { children: ReactNode }) {
  return <NavigationProvider adapter={nextNavigation}>{children}</NavigationProvider>;
}
