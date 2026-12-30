import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";
import { friendsService } from "@/lib/services/friends.service";

export async function friendsPageData(userPublicId: string, fallbackName: string | null) {
  await friendsService.ensureUsername(userPublicId);
  const [lists, ref, [u]] = await Promise.all([
    friendsService.list(userPublicId),
    friendsService.inviteRef(userPublicId),
    db.select({ name: users.name, image: users.image, displayUsername: users.displayUsername }).from(users).where(eq(users.publicId, userPublicId)).limit(1),
  ]);
  return {
    lists,
    inviteUrl: ref ? new URL(`/join?ref=${ref}`, process.env.BETTER_AUTH_URL).toString() : null,
    name: u?.name ?? fallbackName,
    username: u?.displayUsername ?? null,
    image: u?.image ?? null,
  };
}
