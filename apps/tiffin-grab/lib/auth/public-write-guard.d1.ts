import type { Db } from "@/db/d1/client";
import { requestIp } from "@/lib/runtime/platform";
import { headers } from "@/lib/web/headers";
import { captchaPasses } from "./captcha";
import { allowHourly } from "./otp-throttle.d1";

/** Refusal message for a signed-out write, or null. Returned, not thrown, so actions not wrapped in runAction pass it back as `error`. */
export async function publicWriteRefusalD1(db: Db, bucket: string, captchaToken: string | null | undefined, perHour: number): Promise<string | null> {
  const ip = requestIp(await headers());
  if (!(await allowHourly(db, `${bucket}|${ip ?? "?"}`, perHour))) return "Too many attempts. Try again in an hour.";
  if (!(await captchaPasses(captchaToken, ip))) return "Security check failed. Please try again.";
  return null;
}
