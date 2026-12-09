import { getAppClock } from "@/lib/services/app-settings.service";
import { loadPublicClasses } from "@/lib/sessions/public";

const FOOTER_CLASSES = 7;

/** The layout's data: the studio timezone and the footer's class links (id and title only). */
export async function marketingShellData() {
  const [{ timezone }, classes] = await Promise.all([getAppClock(), loadPublicClasses()]);
  return { timezone, footerClasses: classes.slice(0, FOOTER_CLASSES).map(({ publicId, title }) => ({ publicId, title })) };
}
