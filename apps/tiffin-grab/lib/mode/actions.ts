"use server";

import { cookies, headers } from "@/lib/web/headers";
import { setModeCookie, parseMode } from "./cookie";

/** Header switch: remember the chosen template. Sets the caller's own cookie and reads no data. */
export async function setMode(mode: string): Promise<void> {
  const parsed = parseMode(mode);
  if (!parsed) return;
  const host = ((await headers()).get("host") ?? "").split(":")[0]!;
  setModeCookie(await cookies(), parsed, host);
}
