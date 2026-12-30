import { notFound } from "@/lib/web/navigation";
import { getSession } from "@/lib/auth/session";
import { loadPublicClasses } from "@/lib/sessions/public";
import type { SessionCategory } from "@/db/d1/schema/studio";

export const CLASS_SECTIONS = {
  families: ["private", "adults", "birthday"],
  kids: ["kids", "school", "drop_in", "other"],
} as const satisfies Record<string, SessionCategory[]>;

export type ClassSectionKey = keyof typeof CLASS_SECTIONS;

export async function classesPageData() {
  return { classes: await loadPublicClasses() };
}

export async function classSectionPageData(key: ClassSectionKey) {
  const categories: readonly SessionCategory[] = CLASS_SECTIONS[key];
  return { classes: (await loadPublicClasses()).filter((c) => categories.includes(c.category)) };
}

export async function classPageData(id: string) {
  const [classes, session] = await Promise.all([loadPublicClasses(), getSession()]);
  const item = classes.find((c) => c.publicId === id);
  if (!item) notFound();
  return { item, signedIn: Boolean(session?.user) };
}
