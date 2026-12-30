import { eq } from "drizzle-orm";
import { googleSignInEnabled } from "@foundry/auth";
import { db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";
import { hasGoogleLinked } from "@/lib/auth/google-link";
import { personalizationService } from "@/lib/services/personalization.service";
import { redirect } from "@/lib/web/navigation";

export async function accountPageData(userPublicId: string, section: string | undefined) {
  const google = googleSignInEnabled() ? { connected: await hasGoogleLinked(userPublicId) } : null;
  const [[u], personalization] = await Promise.all([
    db
      .select({ name: users.name, email: users.email, image: users.image, passwordSet: users.passwordSet, displayUsername: users.displayUsername })
      .from(users)
      .where(eq(users.publicId, userPublicId))
      .limit(1),
    personalizationService.listAnswersForUser(userPublicId),
  ]);
  if (!u) redirect("/login");
  // The section's icon is a component, so the view resolves the slug itself.
  return { user: u, section, google, personalization };
}
