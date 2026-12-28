import { NotFoundError, ValidationError } from "@foundry/commons";
import { createFriendsService, type Relation } from "@foundry/friends";
import { and, eq, or } from "drizzle-orm";
import { isUniqueViolation } from "@/db/d1/atomic";
import { db } from "@/db/d1/client";
import { friendships, users } from "@/db/d1/schema";

// The package reads and writes through Drizzle and runs on D1 as it is, apart from what is replaced
// below: `request` takes a row lock, and the username methods look for Postgres's unique error code.
type Deps = Parameters<typeof createFriendsService>[0];
const base = createFriendsService({
  db: db as unknown as Deps["db"],
  users: users as unknown as Deps["users"],
  friendships: friendships as unknown as Deps["friendships"],
  inviteSecret: () => process.env.BETTER_AUTH_SECRET,
});

async function customerId(publicId: string): Promise<string> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.publicId, publicId), eq(users.role, "user"), eq(users.status, "active")))
    .limit(1);
  if (!row) throw new NotFoundError("We couldn't find that customer");
  return row.id;
}

/**
 * Ask to be friends. If they already asked you, this accepts. Each step is one guarded statement,
 * and the unique pair index stops two people asking each other from making two rows.
 */
async function request(viewerPublicId: string, targetPublicId: string): Promise<Relation> {
  const me = await customerId(viewerPublicId);
  const them = await customerId(targetPublicId);
  if (me === them) throw new ValidationError("You can't add yourself");
  const accept = () =>
    db
      .update(friendships)
      .set({ status: "accepted", acceptedAt: Date.now() })
      .where(and(eq(friendships.requesterId, them), eq(friendships.addresseeId, me), eq(friendships.status, "pending")))
      .returning({ id: friendships.id });

  if ((await accept()).length) return "friends";
  const made = await db
    .insert(friendships)
    .values({ requesterId: me, addresseeId: them, createdBy: me })
    .onConflictDoNothing()
    .returning({ id: friendships.id });
  if (made.length) return "outgoing";
  // A row for this pair exists. If theirs landed between the two statements above, accept it now.
  if ((await accept()).length) return "friends";
  const [row] = await db
    .select({ requesterId: friendships.requesterId, status: friendships.status })
    .from(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, me), eq(friendships.addresseeId, them)),
        and(eq(friendships.requesterId, them), eq(friendships.addresseeId, me)),
      ),
    )
    .limit(1);
  if (!row) return "none";
  if (row.status === "accepted") return "friends";
  return row.requesterId === me ? "outgoing" : "incoming";
}

async function setUsername(userPublicId: string, raw: string | null): Promise<void> {
  try {
    await base.setUsername(userPublicId, raw);
  } catch (e) {
    if (isUniqueViolation(e)) throw new ValidationError("That username is already taken");
    throw e;
  }
}

/** A random name can collide; the package retries only on Postgres's code, so retry here. */
async function ensureUsername(userPublicId: string): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    try {
      return await base.ensureUsername(userPublicId);
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  return null;
}

export const friendsService = { ...base, request, setUsername, ensureUsername };
