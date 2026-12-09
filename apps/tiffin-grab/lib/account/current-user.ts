import { cache } from "@/lib/runtime/request-cache";
import { redirect } from "@/lib/web/navigation";
import { NotFoundError, type RoleValue } from "@foundry/commons";
import { getSession } from "@/lib/auth/session";
import { usersService } from "@/lib/services/users.service";

export const readUserRow = cache((publicId: string) => usersService.read(publicId));

/**
 * A session that outlives its user row is expired; a status flipped after issue (suspend, deactivate, self delete) ends
 * it here, not only at the next sign-in.
 */
export async function requireActiveUser(userId: string, read: (id: string) => ReturnType<typeof usersService.read> = readUserRow) {
  let user;
  try {
    user = await read(userId);
  } catch (err) {
    if (err instanceof NotFoundError) redirect("/login");
    throw err;
  }
  if (user.status !== "active") redirect("/login?suspended=1");
  return user;
}

export async function requireAccountUser() {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const user = await requireActiveUser(session.user.id);
  return { user, role: session.user.role as RoleValue };
}
